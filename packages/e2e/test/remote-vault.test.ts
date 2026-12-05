// The remote vault client (what the web editor works through) against a real
// server, beside devices that run the sync engine on a folder.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Head, Role } from '@vaultsync/core/protocol';
import { RemoteVault, RemoteVaultError } from '@vaultsync/core/remote-vault';
import type { RemoteErrorKind } from '@vaultsync/core/remote-vault';
import { api, createHarness, waitFor } from './helpers.ts';
import type { Harness } from './helpers.ts';

let h: Harness;
let url: string;
const open: RemoteVault[] = [];

before(async () => {
  h = await createHarness();
  ({ url } = await h.startServer('server'));
});

after(async () => {
  for (const vault of open) vault.stop();
  await h.cleanup();
});

interface Web {
  vault: RemoteVault;
  /** Every change reported for another device's work, in order. */
  changes: Head[];
  statuses: string[];
  token: string;
}

/** A browser-like client of `user` (default "tester") in the vault. */
async function web(vault: string, options: { user?: string; role?: Role; name?: string } = {}): Promise<Web> {
  const user = options.user ?? 'tester';
  const token = await h.signIn(url, user, `${vault}-${options.name ?? 'web'}`);
  await h.grant(url, vault, user, options.role);
  const changes: Head[] = [];
  const statuses: string[] = [];
  const remote = new RemoteVault({
    url,
    token,
    vault,
    device: 'web',
    onChange: (head) => changes.push(head),
    onStatus: (status) => statuses.push(status),
  });
  open.push(remote);
  await remote.start();
  return { vault: remote, changes, statuses, token };
}

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (data: Uint8Array) => new TextDecoder().decode(data);
const paths = (remote: RemoteVault) => remote.files().map((f) => f.path);

async function refused(kind: RemoteErrorKind, action: () => Promise<unknown>): Promise<void> {
  await assert.rejects(action, (err: unknown) => {
    assert.ok(err instanceof RemoteVaultError, String(err));
    assert.equal(err.kind, kind, err.message);
    return true;
  });
}

/** How many files the server holds for a vault. */
async function fileCount(vault: string): Promise<number> {
  const vaults = await api(url, 'GET', '/api/vaults', await h.adminToken(url));
  assert.equal(vaults.status, 200);
  return (vaults.body as { name: string; files: number }[]).find((v) => v.name === vault)?.files ?? 0;
}

test('the list holds the current files, without deleted paths and dot-folders, and follows other devices', async () => {
  const a = await h.device('a', 'list', url);
  await a.write('notes/one.md', 'one\n');
  await a.write('two.md', 'two\n');
  await a.write('gone.md', 'gone\n');
  await a.engine.flush();
  await a.remove('gone.md');
  await a.engine.flush();

  const w = await web('list');
  assert.deepEqual(paths(w.vault), ['notes/one.md', 'two.md']);
  const one = w.vault.file('notes/one.md')!;
  assert.equal(one.size, 4);
  assert.equal(one.device, 'list-a');
  assert.ok(one.mtime > 0);
  assert.equal(w.vault.file('gone.md'), null);
  assert.equal(w.vault.role, 'editor');

  await a.write('three.md', 'three\n');
  await waitFor('the new file to be listed', () => paths(w.vault).includes('three.md'));
  assert.equal(w.changes.at(-1)!.path, 'three.md');
  assert.equal(w.changes.at(-1)!.device, 'list-a');
  await a.remove('two.md');
  await waitFor('the deleted file to leave the list', () => !paths(w.vault).includes('two.md'));
});

test('a read returns the verified content and its hash; a write reaches the device', async () => {
  const a = await h.device('a', 'rw', url);
  await a.write('note.md', 'hello\n');
  await a.engine.flush();
  const w = await web('rw');

  const read = await w.vault.read('note.md');
  assert.equal(text(read.data), 'hello\n');
  assert.equal(read.hash, w.vault.file('note.md')!.hash);
  await refused('not-found', () => w.vault.read('missing.md'));

  const saved = await w.vault.write('note.md', bytes('hello from the browser\n'), read.hash);
  assert.equal(saved.kind, 'saved');
  assert.equal(w.vault.file('note.md')!.hash, saved.hash);
  // The device of a change is the one the token was issued to, whatever the client calls itself.
  assert.equal(w.vault.file('note.md')!.device, 'rw-web');
  assert.deepEqual(w.changes, [], 'its own writes are not reported as changes');
  await waitFor('the edit to reach the device', async () => (await a.read('note.md')) === 'hello from the browser\n');

  // Typing on: each write names the version the previous one produced.
  const again = await w.vault.write('note.md', bytes('hello from the browser\nmore\n'), saved.hash);
  assert.equal(again.kind, 'saved');
  await waitFor('the second edit to reach the device', async () => (await a.read('note.md'))!.endsWith('more\n'));

  // A change made on the device is read back, from the content that came with it.
  await a.write('note.md', 'changed on the device\n');
  await waitFor('the change to be seen', () => w.changes.some((c) => c.path === 'note.md'));
  assert.equal(text((await w.vault.read('note.md')).data), 'changed on the device\n');
});

test('content over 64 KB goes through the blob endpoint, both ways', async () => {
  const a = await h.device('a', 'large', url);
  const w = await web('large');
  const big = new Uint8Array(200_000).map((_, i) => (i * 7) % 251);
  const created = await w.vault.create('img/big.bin', big);
  await waitFor('the large file to reach the device', async () => (await a.files()).includes('img/big.bin'));
  const read = await w.vault.read('img/big.bin');
  assert.equal(read.hash, created.hash);
  assert.equal(Buffer.compare(Buffer.from(read.data), Buffer.from(big)), 0);

  const bigger = new Uint8Array(210_000).fill(9);
  const saved = await w.vault.write('img/big.bin', bigger, read.hash);
  assert.equal(saved.kind, 'saved');
  assert.equal(w.vault.file('img/big.bin')!.size, 210_000);
});

test('edits to different lines are merged, and nothing becomes a conflict copy', async () => {
  const a = await h.device('a', 'merge', url);
  await a.write('note.md', 'first\nmiddle\nlast\n');
  await a.engine.flush();
  const w = await web('merge');
  const base = await w.vault.read('note.md');

  // The device changes the last line while the browser still holds the old version.
  await a.write('note.md', 'first\nmiddle\nLAST\n');
  await a.engine.flush();
  const result = await w.vault.write('note.md', bytes('FIRST\nmiddle\nlast\n'), base.hash);
  assert.equal(result.kind, 'merged');
  assert.equal(text((result as { data: Uint8Array }).data), 'FIRST\nmiddle\nLAST\n');
  assert.equal(w.vault.file('note.md')!.hash, result.hash);
  await waitFor('the merge to reach the device', async () => (await a.read('note.md')) === 'FIRST\nmiddle\nLAST\n');
  assert.deepEqual(paths(w.vault), ['note.md']);
});

test('edits to the same line keep both: the other device at the path, the caller in a conflict copy', async () => {
  const a = await h.device('a', 'clash', url);
  await a.write('note.md', 'one line\n');
  await a.engine.flush();
  const w = await web('clash');
  const base = await w.vault.read('note.md');

  await a.write('note.md', 'the device says this\n');
  await a.engine.flush();
  const result = await w.vault.write('note.md', bytes('the browser says that\n'), base.hash);
  assert.equal(result.kind, 'conflict');
  if (result.kind !== 'conflict') return;
  assert.match(result.copy, /^note \(conflict web \d{8}-\d{6}\)\.md$/);
  assert.equal(text(result.data), 'the device says this\n');
  assert.equal(result.hash, w.vault.file('note.md')!.hash);
  assert.equal(text((await w.vault.read(result.copy)).data), 'the browser says that\n');
  await waitFor('the copy to reach the device', async () => (await a.read(result.copy)) === 'the browser says that\n');
  assert.equal(await a.read('note.md'), 'the device says this\n');
});

test('a binary file changed on both sides is never merged', async () => {
  const a = await h.device('a', 'binary', url);
  await a.write('pic.png', new Uint8Array([1, 2, 3]));
  await a.engine.flush();
  const w = await web('binary');
  const base = await w.vault.read('pic.png');
  await a.write('pic.png', new Uint8Array([4, 5, 6]));
  await a.engine.flush();
  const result = await w.vault.write('pic.png', new Uint8Array([7, 8, 9]), base.hash);
  assert.equal(result.kind, 'conflict');
  if (result.kind !== 'conflict') return;
  assert.deepEqual([...(await w.vault.read(result.copy)).data], [7, 8, 9]);
  assert.deepEqual([...(await w.vault.read('pic.png')).data], [4, 5, 6]);
});

test('a text file that must not be merged line by line is kept twice instead', async () => {
  const a = await h.device('a', 'no-merge', url);
  await a.write('Sketch.excalidraw.md', 'front\nscene one\nend\n');
  await a.engine.flush();
  const w = await web('no-merge');
  const base = await w.vault.read('Sketch.excalidraw.md');
  await a.write('Sketch.excalidraw.md', 'front\nscene one\nEND\n');
  await a.engine.flush();

  // Different lines: a merge would be possible, and is not wanted.
  const result = await w.vault.write('Sketch.excalidraw.md', bytes('FRONT\nscene one\nend\n'), base.hash, { merge: false });
  assert.equal(result.kind, 'conflict');
  if (result.kind !== 'conflict') return;
  assert.match(result.copy, /^Sketch\.excalidraw \(conflict web \d{8}-\d{6}\)\.md$/);
  assert.equal(text(result.data), 'front\nscene one\nEND\n');
  assert.equal(text((await w.vault.read(result.copy)).data), 'FRONT\nscene one\nend\n');
});

test('an edit beats a delete made meanwhile on another device', async () => {
  const a = await h.device('a', 'undelete', url);
  await a.write('note.md', 'kept?\n');
  await a.engine.flush();
  const w = await web('undelete');
  const base = await w.vault.read('note.md');
  await a.remove('note.md');
  await a.engine.flush();
  await waitFor('the deletion to be seen', () => w.vault.file('note.md') === null);

  const result = await w.vault.write('note.md', bytes('kept, and edited\n'), base.hash);
  assert.equal(result.kind, 'saved');
  await waitFor('the note to come back on the device', async () => (await a.read('note.md')) === 'kept, and edited\n');
});

test('create refuses a path that is taken; rename and delete propagate', async () => {
  const a = await h.device('a', 'files', url);
  await a.write('taken.md', 'already here\n');
  await a.engine.flush();
  const w = await web('files');

  await refused('exists', () => w.vault.create('taken.md', bytes('mine\n')));
  assert.equal(await a.read('taken.md'), 'already here\n');

  await w.vault.create('Drafts/new.md', bytes('new\n'));
  await waitFor('the new note to reach the device', async () => (await a.read('Drafts/new.md')) === 'new\n');

  await w.vault.rename('Drafts/new.md', 'Notes/renamed.md');
  await waitFor('the rename to reach the device', async () => (await a.files()).join() === 'Notes/renamed.md,taken.md');
  assert.equal(await a.read('Notes/renamed.md'), 'new\n');
  await refused('exists', () => w.vault.rename('Notes/renamed.md', 'taken.md'));
  assert.deepEqual(paths(w.vault), ['Notes/renamed.md', 'taken.md']);

  await w.vault.remove('Notes/renamed.md', w.vault.file('Notes/renamed.md')!.hash);
  await waitFor('the delete to reach the device', async () => (await a.files()).join() === 'taken.md');
  assert.deepEqual(paths(w.vault), ['taken.md']);
});

test('a delete of a file that changed meanwhile is refused, and the file keeps the other version', async () => {
  const a = await h.device('a', 'late-delete', url);
  await a.write('note.md', 'old\n');
  await a.engine.flush();
  const w = await web('late-delete');
  const seen = (await w.vault.read('note.md')).hash;
  await a.write('note.md', 'edited after the browser looked\n');
  await a.engine.flush();

  await refused('changed', () => w.vault.remove('note.md', seen));
  assert.equal(text((await w.vault.read('note.md')).data), 'edited after the browser looked\n');
  assert.equal(await a.read('note.md'), 'edited after the browser looked\n');
});

test('connecting, listing, reading and disconnecting change nothing in the vault', async () => {
  const a = await h.device('a', 'quiet', url);
  await a.write('one.md', '1\n');
  await a.write('two.md', '2\n');
  await a.engine.flush();
  const b = await h.device('b', 'quiet', url);
  await waitFor('b to have both files', async () => (await b.files()).length === 2);
  const seen: string[] = [];
  const count = await fileCount('quiet');

  for (let i = 0; i < 3; i++) {
    const w = await web('quiet', { name: `web-${i}` });
    w.vault.files();
    await w.vault.read('one.md');
    seen.push(...w.changes.map((c) => c.path));
    w.vault.stop();
  }
  await a.write('three.md', '3\n');
  await waitFor('a later change to arrive at b', async () => (await b.files()).length === 3);
  assert.deepEqual(await b.files(), ['one.md', 'three.md', 'two.md'], 'nothing was deleted or added by the visits');
  assert.equal(await fileCount('quiet'), count + 1);
  assert.deepEqual(seen, []);
});

test('a reader can list and read, and every kind of write is refused before anything is sent', async () => {
  const a = await h.device('a', 'shared', url);
  await a.write('note.md', 'for reading\n');
  await a.engine.flush();
  const w = await web('shared', { user: 'guest', role: 'reader' });
  assert.equal(w.vault.role, 'reader');
  const read = await w.vault.read('note.md');
  assert.equal(text(read.data), 'for reading\n');

  await refused('read-only', () => w.vault.write('note.md', bytes('changed\n'), read.hash));
  await refused('read-only', () => w.vault.create('new.md', bytes('new\n')));
  await refused('read-only', () => w.vault.rename('note.md', 'moved.md'));
  await refused('read-only', () => w.vault.remove('note.md', read.hash));
  assert.deepEqual(await a.files(), ['note.md']);
  assert.equal(await a.read('note.md'), 'for reading\n');
});

test('paths that break the rules are not listed and cannot be written', async () => {
  const w = await web('rules');
  for (const bad of ['.obsidian/app.json', 'notes/.hidden/x.md', '../escape.md', '/abs.md', 'a//b.md', '']) {
    await refused('invalid-path', () => w.vault.create(bad, bytes('x')));
  }
  assert.deepEqual(paths(w.vault), []);
});

test('after the connection drops, the list is brought up to date and the changed paths are reported', async () => {
  const a = await h.device('a', 'reconnect', url);
  await a.write('one.md', '1\n');
  await a.write('two.md', '2\n');
  await a.write('three.md', '3\n');
  await a.engine.flush();
  const w = await web('reconnect');
  assert.equal(paths(w.vault).length, 3);
  // Close the socket under the client, as a network failure would.
  const socket = (w.vault as unknown as { ws: WebSocket }).ws;
  const held = new Promise<void>((resolve) => socket.addEventListener('close', () => resolve()));
  // While it is down, three things happen elsewhere.
  socket.close();
  await held;
  await a.write('one.md', '1 changed\n');
  await a.remove('two.md');
  await a.write('four.md', '4\n');
  await a.engine.flush();

  await waitFor('the client to be online again', () => w.statuses.at(-1) === 'online' && w.statuses.includes('offline'), 10_000);
  assert.deepEqual(paths(w.vault), ['four.md', 'one.md', 'three.md']);
  assert.deepEqual(w.changes.map((c) => c.path).sort(), ['four.md', 'one.md', 'two.md']);
  assert.equal(w.changes.find((c) => c.path === 'two.md')!.hash, null);
  assert.equal(text((await w.vault.read('one.md')).data), '1 changed\n');
});

test('a token the server does not accept ends in an error, not in retries', async () => {
  await h.grant(url, 'refused', 'tester');
  const statuses: string[] = [];
  const remote = new RemoteVault({ url, token: 'not-a-token', vault: 'refused', device: 'web', onStatus: (s) => statuses.push(s) });
  await assert.rejects(remote.start(), /invalid token/);
  assert.equal(statuses.at(-1), 'error');
});
