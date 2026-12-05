// Users, sign-in, device tokens, vault membership and roles, attribution and
// the admin API, against a real server.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import * as nodePath from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { SyncEngine } from '../src/core/engine.ts';
import { JsonStateStore, NodeFS } from '../src/core/nodefs.ts';
import type { ServerMsg } from '../src/core/protocol.ts';
import { createSyncServer } from '../dist/server/server.js';
import { ADMIN, PASSWORD, api, createHarness, waitFor } from './helpers.ts';
import type { Harness } from './helpers.ts';

let h: Harness;
let url: string;
let dataDir: string;

before(async () => {
  h = await createHarness();
  ({ url } = await h.startServer('server'));
  dataDir = nodePath.join(h.root, 'server');
});

after(() => h.cleanup());

const login = (user: string, password: string, device = 'laptop', extra: object = {}) =>
  api(url, 'POST', '/api/auth/login', null, { username: user, password, device, ...extra });

/** Look at the server's database directly, for what no endpoint is allowed to return. */
function query<T>(sql: string, ...params: (string | number)[]): T[] {
  const db = new DatabaseSync(nodePath.join(dataDir, 'vaultsync.db'), { readOnly: true });
  try {
    // Copied into plain objects, which is what deepEqual compares them with.
    return db.prepare(sql).all(...params).map((row) => ({ ...row })) as T[];
  } finally {
    db.close();
  }
}

/** A raw WebSocket conversation: send hello and collect what the server says. */
async function hello(serverUrl: string, token: string, vault: string, device = 'raw'): Promise<{ messages: ServerMsg[]; ws: WebSocket; closed: Promise<void> }> {
  const ws = new WebSocket(serverUrl.replace(/^http/, 'ws') + '/ws');
  const messages: ServerMsg[] = [];
  ws.onmessage = (event) => messages.push(JSON.parse(String(event.data)));
  const closed = new Promise<void>((resolve) => (ws.onclose = () => resolve()));
  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('could not connect'));
  });
  ws.send(JSON.stringify({ t: 'hello', token, vault, device, epoch: null, since: 0 }));
  await waitFor('an answer to hello', () => messages.length > 0);
  return { messages, ws, closed };
}

function push(ws: WebSocket, id: number, path: string, text: string, parent: string | null = null): string {
  const data = Buffer.from(text);
  const hash = createHash('sha256').update(data).digest('hex');
  ws.send(JSON.stringify({ t: 'push', id, path, parent, hash, size: data.length, mtime: Date.now(), data: data.toString('base64') }));
  return hash;
}

// ---------------------------------------------------------------- accounts

test('the first start creates the administrator, and needs a password to do so', async () => {
  const me = await api(url, 'GET', '/api/me', await h.adminToken(url));
  assert.equal(me.status, 200);
  assert.deepEqual({ name: me.body.name, admin: me.body.admin }, { name: 'admin', admin: true });

  await assert.rejects(createSyncServer({ dataDir: nodePath.join(h.root, 'no-admin') }), /VAULTSYNC_ADMIN_PASSWORD/);
  await assert.rejects(
    createSyncServer({ dataDir: nodePath.join(h.root, 'short-admin'), admin: { password: 'too-short' } }),
    /at least 12 characters/,
  );
});

test('a later start ignores the configured administrator password', async () => {
  const dir = 'restart';
  const first = await h.startServer(dir);
  await first.server.close();
  const second = await h.startServer(dir, { admin: { user: 'admin', password: 'a-different-password' } });
  const withNew = await api(second.url, 'POST', '/api/auth/login', null, { username: 'admin', password: 'a-different-password', device: 'd' });
  const withOld = await api(second.url, 'POST', '/api/auth/login', null, { username: 'admin', password: ADMIN.password, device: 'd' });
  assert.equal(withNew.status, 401);
  assert.equal(withOld.status, 200);
});

test('only administrators create users, with valid names and passwords', async () => {
  const admin = await h.adminToken(url);
  const create = (body: object, token: string | null = admin) => api(url, 'POST', '/api/admin/users', token, body);

  assert.equal((await create({ name: 'mira', password: PASSWORD })).status, 201);
  assert.equal((await create({ name: 'Mira', password: PASSWORD })).status, 409, 'names differ only in case');
  assert.equal((await create({ name: 'mira k', password: PASSWORD })).status, 400);
  assert.equal((await create({ name: 'shorty', password: 'abc123' })).status, 400);

  assert.equal((await create({ name: 'nobody', password: PASSWORD }, null)).status, 401);
  const mira = (await login('mira', PASSWORD)).body.token;
  assert.equal((await create({ name: 'nobody', password: PASSWORD }, mira)).status, 403);
  assert.equal((await api(url, 'GET', '/api/admin/overview', mira)).status, 403);

  // Same password, different stored hashes; and nothing readable is stored.
  await create({ name: 'twin', password: PASSWORD });
  const rows = query<{ name: string; password: string }>("SELECT name, password FROM users WHERE name IN ('mira', 'twin')");
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].password, rows[1].password);
  assert.ok(rows.every((r) => r.password.startsWith('scrypt$') && !r.password.includes(PASSWORD)));
});

// ---------------------------------------------------------------- sign-in

test('signing in returns a device token; a wrong password and an unknown user look the same', async () => {
  await h.signIn(url, 'ines', 'setup');
  const ok = await login('ines', PASSWORD, 'ines-desktop');
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.user, { name: 'ines', admin: false });
  assert.equal(ok.body.device, 'ines-desktop');
  assert.ok(Buffer.from(ok.body.token, 'base64url').length >= 32);

  const me = await api(url, 'GET', '/api/me', ok.body.token);
  assert.deepEqual(me.body, { name: 'ines', admin: false, device: 'ines-desktop' });

  const wrong = await login('ines', 'not-the-password');
  const unknown = await login('no-such-user', 'not-the-password');
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.deepEqual(wrong.body, unknown.body);

  assert.equal((await login('ines', PASSWORD, '')).status, 400);
  assert.equal((await login('ines', PASSWORD, 'x'.repeat(65))).status, 400);
});

test('signing in again from the same device replaces its token; the stored value is not a token', async () => {
  await h.signIn(url, 'noor', 'setup');
  const first = (await login('noor', PASSWORD, 'noor-laptop')).body.token;
  const second = (await login('noor', PASSWORD, 'noor-laptop')).body.token;
  assert.equal((await api(url, 'GET', '/api/me', first)).status, 401);
  assert.equal((await api(url, 'GET', '/api/me', second)).status, 200);

  const rows = query<{ token_hash: string }>("SELECT token_hash FROM devices WHERE user = 'noor' AND name = 'noor-laptop' AND revoked_at IS NULL");
  assert.equal(rows.length, 1, 'one device of that name');
  assert.notEqual(rows[0].token_hash, second);
  assert.equal((await api(url, 'GET', '/api/me', rows[0].token_hash)).status, 401);
});

test('signing out revokes the token', async () => {
  const token = await h.signIn(url, 'outgoing', 'phone');
  assert.equal((await api(url, 'POST', '/api/auth/logout', token)).status, 204);
  assert.equal((await api(url, 'GET', '/api/me', token)).status, 401);
});

test('a dashboard session expires after twelve hours, a device token does not', async () => {
  await h.signIn(url, 'webby', 'setup');
  const before = Date.now();
  const web = (await login('webby', PASSWORD, 'browser', { kind: 'web' })).body.token;
  const device = (await login('webby', PASSWORD, 'webby-laptop')).body.token;
  const rows = query<{ kind: string; expires_at: number | null }>("SELECT kind, expires_at FROM devices WHERE user = 'webby' AND name <> 'setup'");
  const webRow = rows.find((r) => r.kind === 'web')!;
  assert.equal(rows.find((r) => r.kind === 'device')!.expires_at, null);
  const hours = (webRow.expires_at! - before) / 3_600_000;
  assert.ok(hours > 11.9 && hours < 12.1, `expires in ${hours} hours`);

  // Move the expiry into the past, as if thirteen hours had gone by.
  const db = new DatabaseSync(nodePath.join(dataDir, 'vaultsync.db'));
  db.prepare("UPDATE devices SET expires_at = ? WHERE user = 'webby' AND kind = 'web'").run(Date.now() - 3_600_000);
  db.close();
  assert.equal((await api(url, 'GET', '/api/me', web)).status, 401);
  assert.equal((await api(url, 'GET', '/api/me', device)).status, 200);
});

test('ten failed sign-ins block the name, even for the right password', async () => {
  await h.signIn(url, 'guessed', 'setup');
  for (let i = 0; i < 10; i++) assert.equal((await login('guessed', `wrong-${i}`)).status, 401);
  assert.equal((await login('guessed', PASSWORD)).status, 429);
  // An unknown name is throttled the same way.
  for (let i = 0; i < 10; i++) assert.equal((await login('ghost', `wrong-${i}`)).status, 401);
  assert.equal((await login('ghost', 'anything')).status, 429);
});

test('a JSON body over 64 KB is refused, while a large blob upload still works', async () => {
  const big = await api(url, 'POST', '/api/auth/login', null, { username: 'admin', password: 'x'.repeat(1024 * 1024), device: 'd' });
  assert.equal(big.status, 413);

  const token = await h.signIn(url, 'tester', 'big-blob');
  await h.grant(url, 'bigblob', 'tester');
  const body = new Uint8Array(5 * 1024 * 1024).fill(7);
  const hash = createHash('sha256').update(body).digest('hex');
  const put = await fetch(`${url}/v/bigblob/blob/${hash}`, { method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body });
  assert.equal(put.status, 201);

  const preflight = await fetch(`${url}/api/auth/login`, {
    method: 'OPTIONS',
    headers: { Origin: 'app://obsidian.md', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
  });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('access-control-allow-methods') ?? '', /POST/);
  assert.match(preflight.headers.get('access-control-allow-headers') ?? '', /Content-Type/i);
});

// ---------------------------------------------------------------- vaults and roles

test('vaults are created explicitly and listed with the caller\'s role', async () => {
  const mira = await h.signIn(url, 'mira', 'mira-macbook');
  assert.deepEqual((await api(url, 'GET', '/api/vaults', await h.signIn(url, 'newcomer', 'n'))).body, []);

  const created = await api(url, 'POST', '/api/vaults', mira, { name: 'research' });
  assert.equal(created.status, 201);
  assert.equal((await api(url, 'POST', '/api/vaults', mira, { name: 'research' })).status, 409);
  assert.equal((await api(url, 'POST', '/api/vaults', await h.signIn(url, 'tomas', 't'), { name: 'research' })).status, 409);
  assert.equal((await api(url, 'POST', '/api/vaults', mira, { name: '../other' })).status, 400);

  await h.grant(url, 'archive-2025', 'mira', 'reader');
  const list = await api(url, 'GET', '/api/vaults', mira);
  assert.deepEqual(
    list.body.map((v: { name: string; role: string }) => [v.name, v.role]),
    [['archive-2025', 'reader'], ['research', 'owner']],
  );
  assert.deepEqual(Object.keys(list.body[0]).sort(), ['bytes', 'files', 'lastChangeAt', 'name', 'role']);
});

test('hello does not create a vault, and an unknown vault looks like a forbidden one', async () => {
  const mira = await h.signIn(url, 'mira', 'mira-macbook');
  const tomas = await h.signIn(url, 'tomas', 'tomas-thinkpad');
  await h.grant(url, 'private', 'mira');

  const unknown = await hello(url, mira, 'never-created');
  const forbidden = await hello(url, tomas, 'private');
  const badName = await hello(url, mira, '../other');
  for (const reply of [unknown, forbidden, badName]) {
    assert.deepEqual(reply.messages, [{ t: 'error', message: 'no access to vault' }]);
    await reply.closed;
  }
  assert.deepEqual(query("SELECT name FROM vaults WHERE name = 'never-created'"), []);

  const invalid = await hello(url, 'not-a-token', 'private');
  assert.deepEqual(invalid.messages, [{ t: 'error', message: 'invalid token' }]);
});

test('a client from before user accounts is refused and loses nothing', async () => {
  const dir = nodePath.join(h.root, 'old-client');
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(nodePath.join(dir, 'note.md'), 'written before the upgrade\n');
  const statuses: string[] = [];
  const engine = new SyncEngine({
    url,
    token: 'the-old-shared-token-0123456789',
    vault: 'private',
    device: 'old-plugin',
    fs: new NodeFS(dir),
    store: new JsonStateStore(nodePath.join(dir, '.vaultsync', 'state.json')),
    onStatus: (status) => statuses.push(status),
  });
  h.engines.push(engine);
  await engine.start();
  await waitFor('the engine stops with an error', () => statuses.at(-1) === 'error');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(statuses.at(-1), 'error', 'it does not retry');
  assert.equal(await fsp.readFile(nodePath.join(dir, 'note.md'), 'utf8'), 'written before the upgrade\n');
});

test('the device name comes from the token, and changes are attributed to user and device', async () => {
  await h.grant(url, 'attributed', 'mira');
  await h.grant(url, 'attributed', 'tomas');
  const mira = await hello(url, await h.signIn(url, 'mira', 'mira-macbook'), 'attributed', 'tomas-thinkpad');
  assert.equal(mira.messages[0].t, 'welcome');
  const first = push(mira.ws, 1, 'note.md', 'from mira\n');
  await waitFor('ack', () => mira.messages.some((m) => m.t === 'ack'));
  const change = mira.messages.find((m) => m.t === 'change') as Extract<ServerMsg, { t: 'change' }>;
  assert.equal(change.change.device, 'mira-macbook', 'the name claimed in hello is ignored');

  const tomas = await hello(url, await h.signIn(url, 'tomas', 'tomas-thinkpad'), 'attributed');
  push(tomas.ws, 1, 'note.md', 'from tomas\n', first);
  await waitFor('ack', () => tomas.messages.some((m) => m.t === 'ack'));

  assert.deepEqual(query("SELECT user, device FROM history WHERE vault = 'attributed' ORDER BY seq"), [
    { user: 'mira', device: 'mira-macbook' },
    { user: 'tomas', device: 'tomas-thinkpad' },
  ]);
  assert.deepEqual(query("SELECT user, device FROM heads WHERE vault = 'attributed'"), [{ user: 'tomas', device: 'tomas-thinkpad' }]);
  mira.ws.close();
  tomas.ws.close();
});

test('a reader receives changes but cannot push or upload', async () => {
  await h.grant(url, 'library', 'mira');
  await h.grant(url, 'library', 'ines', 'reader');
  const writer = await hello(url, await h.signIn(url, 'mira', 'mira-macbook'), 'library');
  const inesToken = await h.signIn(url, 'ines', 'ines-ipad');
  const reader = await hello(url, inesToken, 'library');
  assert.equal((reader.messages[0] as Extract<ServerMsg, { t: 'welcome' }>).role, 'reader');
  assert.equal((writer.messages[0] as Extract<ServerMsg, { t: 'welcome' }>).role, 'editor');

  const hash = push(writer.ws, 1, 'book.md', 'chapter one\n');
  await waitFor('the reader receives the change', () => reader.messages.some((m) => m.t === 'change'));

  const blobsBefore = query("SELECT COUNT(*) AS n FROM history WHERE vault = 'library'");
  const refused = push(reader.ws, 7, 'mine.md', 'a reader wrote this\n');
  await waitFor('reject', () => reader.messages.some((m) => m.t === 'reject'));
  assert.deepEqual(reader.messages.find((m) => m.t === 'reject'), { t: 'reject', id: 7, reason: 'read-only' });
  assert.deepEqual(query("SELECT COUNT(*) AS n FROM history WHERE vault = 'library'"), blobsBefore);

  const auth = { Authorization: `Bearer ${inesToken}` };
  assert.equal((await fetch(`${url}/v/library/blob/${hash}`, { headers: auth })).status, 200, 'a reader downloads');
  assert.equal((await fetch(`${url}/v/library/blob/${refused}`, { headers: auth })).status, 404, 'the refused content was not stored');
  const upload = await fetch(`${url}/v/library/blob/${refused}`, { method: 'PUT', headers: auth, body: 'a reader wrote this\n' });
  assert.equal(upload.status, 403);
  assert.equal((await fetch(`${url}/v/library/blob/${refused}`, { headers: auth })).status, 404);

  // Someone who is not a member learns nothing, not even that the vault exists.
  const outsider = { Authorization: `Bearer ${await h.signIn(url, 'tomas', 'tomas-thinkpad')}` };
  for (const method of ['GET', 'HEAD', 'PUT']) {
    const res = await fetch(`${url}/v/library/blob/${hash}`, { method, headers: outsider, body: method === 'PUT' ? 'chapter one\n' : undefined });
    assert.equal(res.status, 404, method);
  }
  writer.ws.close();
  reader.ws.close();
});

test('revoking a device, disabling a user and removing a member each close the connection', async () => {
  const admin = await h.adminToken(url);
  await h.grant(url, 'shared', 'mira');
  await h.grant(url, 'shared', 'ines');
  await h.grant(url, 'shared', 'leaving');
  await h.grant(url, 'shared', 'fired');

  // A revoked device.
  const inesToken = await h.signIn(url, 'ines', 'ines-desktop');
  const ines = await hello(url, inesToken, 'shared');
  const clients = await api(url, 'GET', '/api/admin/clients', admin);
  const entry = clients.body.connected.find((c: { device: string }) => c.device === 'ines-desktop');
  assert.equal((await api(url, 'DELETE', `/api/admin/devices/${entry.deviceId}`, admin)).status, 204);
  await ines.closed;
  assert.deepEqual((await hello(url, inesToken, 'shared')).messages, [{ t: 'error', message: 'invalid token' }]);
  assert.equal((await api(url, 'DELETE', `/api/admin/devices/${entry.deviceId}`, admin)).status, 404);
  const after = await api(url, 'GET', '/api/admin/clients', admin);
  const everyone = [...after.body.connected, ...after.body.offline].map((c: { device: string }) => c.device);
  assert.ok(!everyone.includes('ines-desktop'), 'a revoked device is no longer a known device');

  // A removed member.
  const leaving = await hello(url, await h.signIn(url, 'leaving', 'l'), 'shared');
  assert.equal((await api(url, 'DELETE', '/api/admin/vaults/shared/members/leaving', admin)).status, 204);
  await leaving.closed;

  // A disabled user.
  const firedToken = await h.signIn(url, 'fired', 'f');
  const fired = await hello(url, firedToken, 'shared');
  assert.equal((await api(url, 'PATCH', '/api/admin/users/fired', admin, { disabled: true })).status, 200);
  await fired.closed;
  assert.deepEqual((await hello(url, firedToken, 'shared')).messages, [{ t: 'error', message: 'invalid token' }]);
  assert.equal((await login('fired', PASSWORD)).status, 401);
  // The record stays, so earlier changes keep their author.
  assert.equal(query("SELECT name FROM users WHERE name = 'fired'").length, 1);

  // A role changed to reader applies to a connection that is already joined.
  const mira = await hello(url, await h.signIn(url, 'mira', 'mira-macbook'), 'shared');
  assert.equal((await api(url, 'PUT', '/api/admin/vaults/shared/members/mira', admin, { role: 'reader' })).status, 204);
  push(mira.ws, 3, 'late.md', 'too late\n');
  await waitFor('reject', () => mira.messages.some((m) => m.t === 'reject'));
  assert.deepEqual(mira.messages.find((m) => m.t === 'reject'), { t: 'reject', id: 3, reason: 'read-only' });
  mira.ws.close();
});

// ---------------------------------------------------------------- statistics

test('changes and conflicts are counted per user and device, and survive compaction', async () => {
  const { server, url: statsUrl } = await h.startServer('server-stats', { keepAllMs: 0, stableMs: 60_000 });
  const admin = await h.adminToken(statsUrl);
  const a = await h.device('a', 'counted', statsUrl, { user: 'mira' });
  const b = await h.device('b', 'counted', statsUrl, { user: 'tomas' });

  for (let i = 1; i <= 20; i++) {
    await a.write('note.md', `draft ${i}\n`);
    await a.engine.flush();
  }
  await waitFor('b has the last draft', async () => (await b.read('note.md')) === 'draft 20\n');
  const counts = async () => {
    const overview = await api(statsUrl, 'GET', '/api/admin/overview', admin);
    return overview.body;
  };
  const beforeCompaction = await counts();
  const mira = beforeCompaction.byUser.find((u: { user: string }) => u.user === 'mira');
  assert.ok(mira.changes >= 15, `mira has ${mira.changes} changes`);
  assert.deepEqual(mira.devices, [{ device: 'counted-a', changes: mira.changes, conflicts: 0 }]);
  assert.equal(beforeCompaction.changes, mira.changes);

  // A repeated push of the current head is not a change.
  const raw = await hello(statsUrl, await h.signIn(statsUrl, 'mira', 'counted-a2'), 'counted');
  const head = (raw.messages[0] as Extract<ServerMsg, { t: 'welcome' }>).changes.find((c) => c.path === 'note.md')!;
  push(raw.ws, 1, 'note.md', 'draft 20\n', head.hash);
  await waitFor('ack', () => raw.messages.some((m) => m.t === 'ack'));
  assert.equal((await counts()).changes, mira.changes);

  // Two devices change the same note from the same parent: the second one conflicts.
  push(raw.ws, 2, 'note.md', 'draft 21 from a2\n', head.hash);
  await waitFor('second ack', () => raw.messages.filter((m) => m.t === 'ack').length === 2);
  const loser = await hello(statsUrl, await h.signIn(statsUrl, 'tomas', 'counted-b2'), 'counted');
  push(loser.ws, 1, 'note.md', 'draft 21 from b2\n', head.hash);
  await waitFor('reject', () => loser.messages.some((m) => m.t === 'reject'));
  const withConflict = await counts();
  assert.equal(withConflict.conflicts, 1);
  assert.equal(withConflict.changes, mira.changes + 1);
  const tomas = withConflict.byUser.find((u: { user: string }) => u.user === 'tomas');
  assert.deepEqual(tomas.devices.find((d: { device: string }) => d.device === 'counted-b2'), { device: 'counted-b2', changes: 0, conflicts: 1 });
  assert.ok(withConflict.byUser.find((u: { user: string }) => u.user === 'mira').devices.every((d: { conflicts: number }) => d.conflicts === 0));
  raw.ws.close();
  loser.ws.close();

  await new Promise((r) => setTimeout(r, 20));
  const removed = await server.compact();
  assert.ok(removed.versions >= 10, `only ${removed.versions} versions removed`);
  const afterCompaction = await counts();
  assert.equal(afterCompaction.changes, withConflict.changes);
  assert.equal(afterCompaction.conflicts, 1);
});

// ---------------------------------------------------------------- admin API

test('the overview and the client list describe who is connected', async () => {
  const { url: adminUrl } = await h.startServer('server-admin');
  const admin = await h.adminToken(adminUrl);
  assert.equal((await api(adminUrl, 'GET', '/api/admin/overview')).status, 401);

  const online = await h.device('macbook', 'research', adminUrl, { user: 'mira' });
  const offline = await h.device('laptop', 'research', adminUrl, { user: 'noor' });
  await online.write('one.md', '1\n');
  await online.write('two.md', '22\n');
  await online.engine.flush();
  await waitFor('noor has both', async () => (await offline.files()).length === 2);
  const wentOffline = Date.now();
  await offline.engine.stop();
  await waitFor('the server sees noor leave', async () => {
    const c = await api(adminUrl, 'GET', '/api/admin/clients', admin);
    return c.body.connected.length === 1;
  });

  const overview = (await api(adminUrl, 'GET', '/api/admin/overview', admin)).body;
  assert.deepEqual(overview.clients, { connected: 1, known: 2 });
  assert.deepEqual(overview.vaults, { total: 1, active: 1, bytes: 5 });
  assert.equal(overview.changes, 2);
  assert.equal(overview.conflicts, 0);
  assert.deepEqual(overview.byUser, [{ user: 'mira', changes: 2, conflicts: 0, devices: [{ device: 'research-macbook', changes: 2, conflicts: 0 }] }]);
  // A range in the past holds nothing.
  const past = (await api(adminUrl, 'GET', `/api/admin/overview?from=0&to=${Date.now() - 7 * 86_400_000}`, admin)).body;
  assert.equal(past.changes, 0);

  const clients = (await api(adminUrl, 'GET', '/api/admin/clients', admin)).body;
  assert.equal(clients.connected.length, 1);
  const c = clients.connected[0];
  assert.deepEqual([c.device, c.platform, c.user, c.vault, c.changes], ['research-macbook', 'test', 'mira', 'research', 2]);
  assert.ok(c.joinedAt <= Date.now() && c.joinedAt > Date.now() - 60_000);
  assert.equal(clients.offline.length, 1);
  assert.deepEqual([clients.offline[0].device, clients.offline[0].user], ['research-laptop', 'noor']);
  assert.ok(clients.offline[0].lastSeenAt >= wentOffline - 50, 'last seen is the time of the disconnect');

  const vaults = (await api(adminUrl, 'GET', '/api/admin/vaults', admin)).body;
  assert.equal(vaults.length, 1);
  assert.deepEqual([vaults[0].name, vaults[0].files, vaults[0].bytes, vaults[0].clients], ['research', 2, 5, 1]);
  assert.deepEqual(vaults[0].members, [
    { user: 'admin', role: 'owner' },
    { user: 'mira', role: 'editor' },
    { user: 'noor', role: 'editor' },
  ]);
});

test('administrators manage users, devices and members, and no secret is ever returned', async () => {
  const { url: adminUrl } = await h.startServer('server-manage');
  const admin = await h.adminToken(adminUrl);
  const call = (method: string, path: string, body?: unknown) => api(adminUrl, method, `/api/admin${path}`, admin, body);
  const signIn = (user: string, password: string) =>
    api(adminUrl, 'POST', '/api/auth/login', null, { username: user, password, device: `${user}-phone` });

  assert.equal((await call('POST', '/users', { name: 'ines', password: 'a-long-password' })).status, 201);
  const device = (await signIn('ines', 'a-long-password')).body.token;

  // A password reset: the new one works, the old one does not, and devices stay signed in.
  assert.equal((await call('PATCH', '/users/ines', { password: 'another-password' })).status, 200);
  assert.equal((await signIn('ines', 'a-long-password')).status, 401);
  assert.equal((await api(adminUrl, 'GET', '/api/me', device)).status, 200);
  assert.equal((await api(adminUrl, 'POST', '/api/auth/login', null, { username: 'ines', password: 'another-password', device: 'other' })).status, 200);
  assert.equal((await call('PATCH', '/users/ines', { password: 'short' })).status, 400);
  assert.equal((await call('GET', '/users/nobody')).status, 404);

  // The last administrator can be neither disabled nor demoted.
  assert.equal((await call('PATCH', '/users/admin', { disabled: true })).status, 409);
  assert.equal((await call('PATCH', '/users/admin', { admin: false })).status, 409);
  assert.equal((await call('PATCH', '/users/ines', { admin: true })).status, 200);
  assert.equal((await call('PATCH', '/users/ines', { admin: false })).status, 200);

  // Members and roles.
  assert.equal((await api(adminUrl, 'POST', '/api/vaults', admin, { name: 'team-wiki' })).status, 201);
  assert.equal((await call('PUT', '/vaults/team-wiki/members/ines', { role: 'editor' })).status, 204);
  const mine = await api(adminUrl, 'GET', '/api/vaults', device);
  assert.deepEqual(mine.body.map((v: { name: string; role: string }) => [v.name, v.role]), [['team-wiki', 'editor']]);
  assert.equal((await call('PUT', '/vaults/team-wiki/members/ines', { role: 'manager' })).status, 400);
  assert.equal((await call('PUT', '/vaults/no-such-vault/members/ines', { role: 'editor' })).status, 404);
  assert.equal((await call('PUT', '/vaults/team-wiki/members/nobody', { role: 'editor' })).status, 404);
  assert.equal((await call('DELETE', '/vaults/team-wiki/members/admin')).status, 409, 'the last owner stays');
  assert.equal((await call('PUT', '/vaults/team-wiki/members/admin', { role: 'editor' })).status, 409);
  assert.equal((await call('DELETE', '/vaults/team-wiki/members/ines')).status, 204);
  assert.equal((await call('DELETE', '/vaults/team-wiki/members/ines')).status, 404);

  const users = (await call('GET', '/users')).body;
  assert.deepEqual(users.map((u: { name: string }) => u.name), ['admin', 'ines']);
  assert.equal(users[1].devices, 2);
  const detail = (await call('GET', '/users/ines')).body;
  assert.deepEqual(detail.devices.map((d: { name: string }) => d.name).sort(), ['ines-phone', 'other']);

  // Nothing the admin API returns contains a token or a hash.
  const hashes = new DatabaseSync(nodePath.join(h.root, 'server-manage', 'vaultsync.db'), { readOnly: true });
  const secrets = [
    ...(hashes.prepare('SELECT password AS s FROM users').all() as { s: string }[]),
    ...(hashes.prepare('SELECT token_hash AS s FROM devices WHERE token_hash IS NOT NULL').all() as { s: string }[]),
  ].map((r) => r.s);
  hashes.close();
  secrets.push(device);
  for (const path of ['/overview', '/clients', '/users', '/users/ines', '/vaults']) {
    const text = JSON.stringify((await call('GET', path)).body);
    for (const secret of secrets) assert.ok(!text.includes(secret), `${path} leaks a secret`);
    assert.ok(!/password|token/i.test(text), `${path} names a password or token field`);
  }
});

// ---------------------------------------------------------------- upgrade

test('a data directory from before user accounts is upgraded in place and can be rolled back', async () => {
  // Build what a 0.1 server leaves behind: its three tables, one vault, one file.
  const dir = nodePath.join(h.root, 'server-upgrade');
  const body = Buffer.from('written under 0.1\n');
  const hash = createHash('sha256').update(body).digest('hex');
  await fsp.mkdir(nodePath.join(dir, 'blobs', 'legacy', hash.slice(0, 2)), { recursive: true });
  await fsp.writeFile(nodePath.join(dir, 'blobs', 'legacy', hash.slice(0, 2), hash), body);
  const old = new DatabaseSync(nodePath.join(dir, 'vaultsync.db'));
  old.exec(`
    CREATE TABLE vaults (name TEXT PRIMARY KEY, epoch TEXT NOT NULL, seq INTEGER NOT NULL);
    CREATE TABLE heads (
      vault TEXT NOT NULL, path TEXT NOT NULL, seq INTEGER NOT NULL, hash TEXT,
      size INTEGER NOT NULL, mtime INTEGER NOT NULL, device TEXT NOT NULL, PRIMARY KEY (vault, path));
    CREATE INDEX heads_by_seq ON heads (vault, seq);
    CREATE TABLE history (
      vault TEXT NOT NULL, seq INTEGER NOT NULL, path TEXT NOT NULL, hash TEXT,
      size INTEGER NOT NULL, mtime INTEGER NOT NULL, device TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (vault, seq));
  `);
  old.prepare("INSERT INTO vaults VALUES ('legacy', 'epoch-from-0.1', 1)").run();
  old.prepare("INSERT INTO heads VALUES ('legacy', 'old.md', 1, ?, ?, 1000, 'old-device')").run(hash, body.length);
  old.prepare("INSERT INTO history VALUES ('legacy', 1, 'old.md', ?, ?, 1000, 'old-device', 1000)").run(hash, body.length);
  old.close();

  const upgraded = await h.startServer('server-upgrade');
  const admin = await h.signIn(upgraded.url, ADMIN.user, 'admin-laptop');
  const vaults = await api(upgraded.url, 'GET', '/api/vaults', admin);
  assert.deepEqual(vaults.body.map((v: { name: string; role: string }) => [v.name, v.role]), [['legacy', 'owner']]);

  // The vault is the same copy: a device that had synced it is told only what is new.
  const known = new WebSocket(upgraded.url.replace(/^http/, 'ws') + '/ws');
  const messages: ServerMsg[] = [];
  known.onmessage = (event) => messages.push(JSON.parse(String(event.data)));
  await new Promise<void>((resolve) => (known.onopen = () => resolve()));
  known.send(JSON.stringify({ t: 'hello', token: admin, vault: 'legacy', device: 'x', epoch: 'epoch-from-0.1', since: 1 }));
  await waitFor('welcome', () => messages.length > 0);
  assert.deepEqual(messages[0], { t: 'welcome', epoch: 'epoch-from-0.1', seq: 1, changes: [], role: 'owner' });
  known.close();

  // A new device receives the old file, and can change it.
  const fresh = await h.device('new', 'legacy', upgraded.url, { user: ADMIN.user });
  await waitFor('the old file arrives', async () => (await fresh.read('old.md')) === 'written under 0.1\n');
  await fresh.write('new.md', 'written under 0.2\n');
  await fresh.engine.flush();
  await fresh.engine.stop();
  await upgraded.server.close();

  // Roll back: a 0.1 server reads and writes these tables with exactly these statements.
  const rolledBack = new DatabaseSync(nodePath.join(dir, 'vaultsync.db'));
  assert.deepEqual({ ...rolledBack.prepare("SELECT epoch, seq FROM vaults WHERE name = 'legacy'").get() }, { epoch: 'epoch-from-0.1', seq: 2 });
  const heads = rolledBack.prepare("SELECT seq, path, hash, size, mtime, device FROM heads WHERE vault = 'legacy' AND seq > 0 ORDER BY seq").all();
  assert.deepEqual(heads.map((r) => r.path), ['old.md', 'new.md']);
  rolledBack
    .prepare(
      `INSERT INTO heads (vault, path, seq, hash, size, mtime, device) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (vault, path) DO UPDATE SET seq = excluded.seq, hash = excluded.hash, size = excluded.size,
         mtime = excluded.mtime, device = excluded.device`,
    )
    .run('legacy', 'after-rollback.md', 3, hash, body.length, 2000, 'old-device');
  rolledBack
    .prepare('INSERT INTO history (vault, seq, path, hash, size, mtime, device, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run('legacy', 3, 'after-rollback.md', hash, body.length, 2000, 'old-device', 2000);
  rolledBack.close();
});

// ---------------------------------------------------------------- engine

test('the first sync reports progress up to the total', async () => {
  const a = await h.device('a', 'progress', url);
  for (let i = 0; i < 12; i++) await a.write(`n${i}.md`, `note ${i}\n`);
  await a.engine.flush();
  const b = await h.device('b', 'progress', url);
  await waitFor('b has every note', async () => (await b.files()).length === 12);
  assert.deepEqual(b.progress[0], [0, 12]);
  assert.deepEqual(b.progress.at(-1), [12, 12]);
  assert.deepEqual(b.progress.map((p) => p[0]), [...Array(13).keys()]);
  assert.deepEqual(a.progress, [], 'nothing to catch up on an empty vault');
});

test('a reader\'s edits are neither sent nor lost, and a remote change keeps both versions', async () => {
  const writer = await h.device('writer', 'readonly', url, { user: 'mira' });
  await writer.write('note.md', 'one\ntwo\nthree\n');
  await writer.write('other.md', 'original\n');
  await writer.engine.flush();

  const reader = await h.device('reader', 'readonly', url, { user: 'ines', role: 'reader' });
  await waitFor('the reader has both notes', async () => (await reader.files()).length === 2);
  await waitFor('the reader is idle', () => reader.statuses.at(-1) === 'idle');
  assert.deepEqual(reader.roles, ['reader']);
  assert.ok(reader.statuses.indexOf('idle') > 0, 'the role is known before the engine is idle');

  // Local edits and a new file stay on the reader's device and reach nobody.
  await reader.write('note.md', 'one\ntwo\nTHREE (the reader)\n');
  await reader.write('other.md', 'the reader rewrote this\n');
  await reader.write('mine.md', 'only here\n');
  await reader.engine.flush();
  await reader.engine.syncNow();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(await writer.read('note.md'), 'one\ntwo\nthree\n');
  assert.deepEqual(await writer.files(), ['note.md', 'other.md']);
  assert.equal(await reader.read('mine.md'), 'only here\n');
  assert.ok(!reader.statuses.includes('error') && !reader.statuses.includes('offline'));

  // The writer changes both notes. One merges; the other cannot, so both versions are kept.
  await writer.write('note.md', 'ONE (the writer)\ntwo\nthree\n');
  await writer.write('other.md', 'the writer rewrote this\n');
  await writer.engine.flush();
  await waitFor('the reader has the merge', async () => (await reader.read('note.md')) === 'ONE (the writer)\ntwo\nTHREE (the reader)\n');
  await waitFor('the reader has the writer\'s version', async () => (await reader.read('other.md')) === 'the writer rewrote this\n');
  const copy = (await reader.files()).find((f) => f.includes('conflict'))!;
  assert.equal(await reader.read(copy), 'the reader rewrote this\n');
  assert.equal(await reader.read('mine.md'), 'only here\n');
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(await writer.files(), ['note.md', 'other.md'], 'nothing of the reader\'s reached the vault');
});

test('a role changed to reader while connected stops pushes without an error', async () => {
  const admin = await h.adminToken(url);
  const dev = await h.device('demoted', 'demotion', url, { user: 'tomas' });
  const other = await h.device('other', 'demotion', url, { user: 'mira' });
  await dev.write('before.md', 'sent\n');
  await waitFor('the first note arrives', async () => (await other.read('before.md')) === 'sent\n');

  assert.equal((await api(url, 'PUT', '/api/admin/vaults/demotion/members/tomas', admin, { role: 'reader' })).status, 204);
  await dev.write('after.md', 'not sent\n');
  await dev.engine.flush();
  await waitFor('the engine learns its role', () => dev.roles.at(-1) === 'reader');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(await dev.read('after.md'), 'not sent\n', 'the local file is kept');
  assert.equal(await other.read('after.md'), null);
  assert.ok(!dev.statuses.includes('error') && !dev.statuses.includes('offline'), dev.statuses.join());
});
