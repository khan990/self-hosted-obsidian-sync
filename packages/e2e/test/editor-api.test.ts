// What the server adds for the web editor: editor sessions, the list of a
// vault's connected clients, and search of note contents.

import assert from 'node:assert/strict';
import { promises as fsp } from 'node:fs';
import * as nodePath from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { login, searchVault, vaultClients } from '@vaultsync/core/api';
import { RemoteVault } from '@vaultsync/core/remote-vault';
import { PASSWORD, api, createHarness, waitFor } from './helpers.ts';
import type { Harness } from './helpers.ts';

let h: Harness;
let url: string;
let dataDir: string;
const open: RemoteVault[] = [];

before(async () => {
  h = await createHarness();
  ({ url } = await h.startServer('server'));
  dataDir = nodePath.join(h.root, 'server');
});

after(async () => {
  for (const vault of open) vault.stop();
  await h.cleanup();
});

function db(): DatabaseSync {
  return new DatabaseSync(nodePath.join(dataDir, 'vaultsync.db'));
}

/** Sign in as the web editor does. The user exists already. */
const editorSession = (user: string) => login(url, { username: user, password: PASSWORD, device: 'web', platform: 'browser', kind: 'editor' });

async function join(token: string, vault: string): Promise<RemoteVault> {
  const remote = new RemoteVault({ url, token, vault, device: 'web' });
  open.push(remote);
  await remote.start();
  return remote;
}

const bytes = (text: string) => new TextEncoder().encode(text);

// ---------------------------------------------------------------- editor sessions

test('two browsers of one user work at the same time, as clients and not as devices', async () => {
  await h.grant(url, 'journal', 'mira');
  const first = await editorSession('mira');
  const second = await editorSession('mira');
  assert.notEqual(first.token, second.token);
  assert.equal(first.device, 'web');
  for (const session of [first, second]) {
    assert.equal((await api(url, 'GET', '/api/me', session.token)).status, 200);
  }

  const a = await join(first.token, 'journal');
  const b = await join(second.token, 'journal');
  await a.create('from-a.md', bytes('a\n'));
  await waitFor('the second browser to see the first one\'s note', () => b.file('from-a.md') !== null);

  // Listed as connected clients of the vault, twice, while connected.
  const clients = await vaultClients(url, first.token, 'journal');
  assert.deepEqual(clients.map((c) => [c.user, c.device, c.platform]), [['mira', 'web', 'browser'], ['mira', 'web', 'browser']]);
  // Not among the user's devices, which are what can be revoked one by one in the dashboard.
  const user = await api(url, 'GET', '/api/admin/users/mira', await h.adminToken(url));
  assert.deepEqual(user.body.devices, []);

  // Signing out ends that session and its connection, and leaves the other.
  assert.equal((await api(url, 'POST', '/api/auth/logout', first.token)).status, 204);
  assert.equal((await api(url, 'GET', '/api/me', first.token)).status, 401);
  assert.equal((await api(url, 'GET', '/api/me', second.token)).status, 200);
  await waitFor('one client to be left', async () => (await vaultClients(url, second.token, 'journal')).length === 1);
});

test('a change from the editor is recorded with the user and the device "web"', async () => {
  await h.grant(url, 'attributed', 'mira');
  const watcher = await h.device('laptop', 'attributed', url, { user: 'mira' });
  const session = await editorSession('mira');
  const vault = await join(session.token, 'attributed');
  await vault.create('note.md', bytes('from the browser\n'));
  await waitFor('the note to reach the laptop', async () => (await watcher.read('note.md')) === 'from the browser\n');

  const store = db();
  const row = store.prepare("SELECT user, device FROM heads WHERE vault = 'attributed' AND path = 'note.md'").get();
  store.close();
  assert.deepEqual({ ...row }, { user: 'mira', device: 'web' });
});

test('an editor session ends after twelve hours', async () => {
  await h.grant(url, 'expiring', 'lapsed');
  const before = Date.now();
  const session = await editorSession('lapsed');
  const store = db();
  const row = store.prepare("SELECT expires_at FROM devices WHERE user = 'lapsed' AND kind = 'editor'").get() as { expires_at: number };
  const hours = (row.expires_at - before) / 3_600_000;
  assert.ok(hours > 11.9 && hours < 12.1, `expires in ${hours} hours`);
  // As if thirteen hours had gone by.
  store.prepare("UPDATE devices SET expires_at = expires_at - ? WHERE user = 'lapsed' AND kind = 'editor'").run(13 * 3_600_000);
  store.close();

  assert.equal((await api(url, 'GET', '/api/me', session.token)).status, 401);
  const remote = new RemoteVault({ url, token: session.token, vault: 'expiring', device: 'web' });
  await assert.rejects(remote.start(), /invalid token/);
});

// ---------------------------------------------------------------- clients of a vault

test('members see who is connected to a vault; others are told there is no such vault', async () => {
  const laptop = await h.device('laptop', 'team', url, { user: 'mira' });
  await h.device('phone', 'team', url, { user: 'tomas' });
  const guest = await h.signIn(url, 'guest', 'guest-tablet');
  await h.grant(url, 'team', 'guest', 'reader');
  const outsider = await h.signIn(url, 'outsider', 'outsider-pc');
  void laptop;

  const seen = await api(url, 'GET', '/api/vaults/team/clients', guest);
  assert.equal(seen.status, 200);
  assert.deepEqual(
    seen.body.map((c: { user: string; device: string; platform: string }) => [c.user, c.device, c.platform]),
    [['mira', 'team-laptop', 'test'], ['tomas', 'team-phone', 'test']],
  );
  assert.ok(seen.body.every((c: { joinedAt: number }) => c.joinedAt > 0));
  assert.ok(!JSON.stringify(seen.body).includes('address'), 'where a device connects from is for administrators only');

  assert.equal((await api(url, 'GET', '/api/vaults/team/clients', outsider)).status, 404);
  assert.equal((await api(url, 'GET', '/api/vaults/no-such-vault/clients', guest)).status, 404);
  assert.equal((await api(url, 'GET', '/api/vaults/team/clients')).status, 401);
});

// ---------------------------------------------------------------- search

test('search finds notes by their text, whatever the case, with a snippet around the match', async () => {
  const a = await h.device('a', 'library', url, { user: 'mira' });
  await a.write('Field notes/Tides.md', '# Tides\n\nThe heron follows the tidal cycle closely, arriving an hour before low water every day of the survey.\n');
  await a.write('Other.md', 'Nothing about the sea here.\n');
  await a.write('Gone.md', 'A tidal note that is deleted below.\n');
  await a.write('picture.png', new TextEncoder().encode('tidal bytes inside an image'));
  await a.write('data.json', '{"tidal": true}\n');
  await a.engine.flush();
  await a.remove('Gone.md');
  await a.engine.flush();
  const token = await h.signIn(url, 'mira', 'library-search');

  const found = await searchVault(url, token, 'library', 'tidal');
  assert.equal(found.truncated, false);
  assert.deepEqual(found.results.map((r) => r.path), ['Field notes/Tides.md']);
  const [hit] = found.results;
  assert.match(hit.snippet, /follows the tidal cycle closely/);
  assert.ok(hit.snippet.length <= 90, `${hit.snippet.length} characters`);
  assert.ok(!hit.snippet.includes('\n'));
  assert.ok(hit.mtime > 0);

  assert.deepEqual((await searchVault(url, token, 'library', 'TIDAL CYCLE')).results.map((r) => r.path), ['Field notes/Tides.md']);
  assert.deepEqual((await searchVault(url, token, 'library', 'no such words anywhere')).results, []);
  // A match in the first line and at the very end.
  assert.match((await searchVault(url, token, 'library', '# Tides')).results[0].snippet, /^# Tides The heron/);
  assert.match((await searchVault(url, token, 'library', 'of the survey.')).results[0].snippet, /of the survey\.$/);
});

test('search is for members, in any role, and takes two to a hundred characters', async () => {
  const a = await h.device('a', 'members-only', url, { user: 'mira' });
  await a.write('note.md', 'findable text\n');
  await a.engine.flush();
  const reader = await h.signIn(url, 'guest', 'guest-reader');
  await h.grant(url, 'members-only', 'guest', 'reader');
  const outsider = await h.signIn(url, 'outsider', 'outsider-search');
  const search = (token: string | null, query: string, vault = 'members-only') =>
    api(url, 'GET', `/api/vaults/${vault}/search?q=${encodeURIComponent(query)}`, token);

  const asReader = await search(reader, 'findable');
  assert.equal(asReader.status, 200);
  assert.equal(asReader.body.results.length, 1);

  assert.equal((await search(outsider, 'findable')).status, 404);
  assert.equal((await search(reader, 'findable', 'no-such-vault')).status, 404);
  assert.equal((await search(null, 'findable')).status, 401);
  assert.equal((await search(reader, 'f')).status, 400);
  assert.equal((await search(reader, '   f   ')).status, 400);
  assert.equal((await search(reader, 'x'.repeat(101))).status, 400);
  assert.equal((await api(url, 'GET', '/api/vaults/members-only/search', reader)).status, 400);
  assert.equal((await search(reader, 'x'.repeat(100))).status, 200);
});

test('at most twenty results come back, with a note that there are more, and nothing is stored', async () => {
  const a = await h.device('a', 'many', url, { user: 'mira' });
  for (let i = 0; i < 25; i++) await a.write(`notes/${String(i).padStart(2, '0')}.md`, `note ${i} mentions the lighthouse\n`);
  await a.engine.flush();
  const token = await h.signIn(url, 'mira', 'many-search');

  /** Every file of the data directory with its size, and every table with its number of rows. */
  const snapshot = async () => {
    const files = (await fsp.readdir(nodePath.join(dataDir, 'blobs'), { recursive: true })).sort();
    const store = db();
    const tables = (store.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
      ({ name }) => [name, (store.prepare(`SELECT COUNT(*) AS n FROM ${name}`).get() as { n: number }).n],
    );
    store.close();
    return { files, tables };
  };
  const before = await snapshot();

  const found = await searchVault(url, token, 'many', 'lighthouse');
  assert.equal(found.results.length, 20);
  assert.equal(found.truncated, true);
  assert.equal(new Set(found.results.map((r) => r.path)).size, 20);
  for (let i = 0; i < 30; i++) await searchVault(url, token, 'many', `note ${i}`);
  assert.equal((await searchVault(url, token, 'many', 'note 7 mentions')).truncated, false);

  assert.deepEqual(await snapshot(), before);
});

// ---------------------------------------------------------------- the editor's files

test('the built editor is served under /app with a policy that allows scripts from this origin only', async () => {
  const built = nodePath.join(h.root, 'web-built');
  await fsp.mkdir(nodePath.join(built, 'login'), { recursive: true });
  await fsp.writeFile(nodePath.join(built, 'index.html'), '<!doctype html><title>editor</title>');
  await fsp.writeFile(nodePath.join(built, 'login', 'index.html'), '<!doctype html><title>sign in</title>');
  const { url: withEditor } = await h.startServer('with-editor', { webDir: built });

  for (const [path, title] of [['/app/', 'editor'], ['/app/login/', 'sign in']]) {
    const res = await fetch(withEditor + path);
    assert.equal(res.status, 200, path);
    assert.ok((await res.text()).includes(`<title>${title}</title>`));
    const csp = res.headers.get('content-security-policy') ?? '';
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /script-src 'self';/, 'no inline script, no evaluated code, no other host');
    assert.ok(!/https?:\/\/|unsafe-eval|\*/.test(csp), csp);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  }
  // The rest of the server still works beside it.
  assert.equal((await fetch(withEditor + '/health')).status, 200);
});

test('a server without the editor\'s files answers 404 at /app and works otherwise', async () => {
  const empty = nodePath.join(h.root, 'web-missing');
  await fsp.mkdir(empty, { recursive: true });
  const { url: without } = await h.startServer('without-editor', { webDir: empty });
  assert.equal((await fetch(without + '/app/')).status, 404);
  assert.equal((await fetch(without + '/health')).status, 200);
  assert.equal((await api(without, 'POST', '/api/auth/login', null, { username: 'admin', password: 'admin-password-0123', device: 'd' })).status, 200);
});
