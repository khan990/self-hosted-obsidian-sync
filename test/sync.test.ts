import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import * as nodePath from 'node:path';
import { after, before, test } from 'node:test';
import { SyncEngine } from '../src/core/engine.ts';
import { JsonStateStore, NodeFS } from '../src/core/nodefs.ts';
// The server is compiled first (see "pretest"): Nest's decorators cannot run from source.
import { createSyncServer } from '../dist/server/server.js';
import type { SyncServer } from '../dist/server/server.js';

const TOKEN = 'test-token-0123456789';
let root: string;
let server: SyncServer;
let url: string;
const engines: SyncEngine[] = [];

async function startServer(name: string): Promise<{ server: SyncServer; url: string }> {
  const s = await createSyncServer({ dataDir: nodePath.join(root, name), token: TOKEN });
  await new Promise<void>((resolve) => s.http.listen(0, '127.0.0.1', resolve));
  return { server: s, url: `http://127.0.0.1:${(s.http.address() as AddressInfo).port}` };
}

before(async () => {
  root = await fsp.mkdtemp(nodePath.join(tmpdir(), 'vaultsync-test-'));
  ({ server, url } = await startServer('server'));
});

after(async () => {
  try {
    await Promise.all(engines.map((e) => e.stop()));
  } finally {
    await server.close();
    await fsp.rm(root, { recursive: true, force: true });
  }
});

interface Device {
  dir: string;
  engine: SyncEngine;
  start(serverUrl?: string): Promise<SyncEngine>;
  write(path: string, content: string | Uint8Array): Promise<void>;
  read(path: string): Promise<string | null>;
  remove(path: string): Promise<void>;
  files(): Promise<string[]>;
}

async function device(name: string, vault: string, firstUrl?: string): Promise<Device> {
  const dir = nodePath.join(root, `${vault}-${name}`);
  await fsp.mkdir(dir, { recursive: true });
  const fs = new NodeFS(dir);
  const dev: Device = {
    dir,
    engine: undefined as unknown as SyncEngine,
    async start(serverUrl = url) {
      dev.engine = new SyncEngine({
        url: serverUrl,
        token: TOKEN,
        vault,
        device: name,
        fs,
        store: new JsonStateStore(nodePath.join(dir, '.vaultsync', 'state.json')),
        pushDelayMs: 10,
        confirmMassDelete: async () => false,
      });
      engines.push(dev.engine);
      await dev.engine.start();
      return dev.engine;
    },
    async write(path, content) {
      const full = nodePath.join(dir, path);
      await fsp.mkdir(nodePath.dirname(full), { recursive: true });
      await fsp.writeFile(full, content);
      dev.engine.notifyLocal(path);
    },
    read: (path) => fsp.readFile(nodePath.join(dir, path), 'utf8').catch(() => null),
    async remove(path) {
      await fsp.rm(nodePath.join(dir, path));
      dev.engine.notifyLocal(path);
    },
    files: async () => (await fs.list()).map((f) => f.path).sort(),
  };
  await dev.start(firstUrl);
  return dev;
}

async function waitFor(what: string, cond: () => Promise<boolean>, ms = 5000): Promise<void> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await cond()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail(`timed out waiting for: ${what}`);
}

test('create, edit and delete propagate live between devices', async () => {
  const a = await device('a', 'live');
  const b = await device('b', 'live');

  await a.write('notes/hello.md', 'hello\n');
  await waitFor('create reaches b', async () => (await b.read('notes/hello.md')) === 'hello\n');

  await b.write('notes/hello.md', 'hello from b\n');
  await waitFor('edit reaches a', async () => (await a.read('notes/hello.md')) === 'hello from b\n');

  await a.remove('notes/hello.md');
  await waitFor('delete reaches b', async () => (await b.read('notes/hello.md')) === null);
});

test('binary files round-trip unchanged', async () => {
  const a = await device('a', 'binary');
  const b = await device('b', 'binary');
  const bytes = new Uint8Array(70_000).map((_, i) => (i * 31) % 256);
  await a.write('img/pic.png', bytes);
  await waitFor('binary reaches b', async () => {
    const got = await fsp.readFile(nodePath.join(b.dir, 'img/pic.png')).catch(() => null);
    return got !== null && Buffer.compare(got, Buffer.from(bytes)) === 0;
  });
});

test('a device that joins later receives the existing vault', async () => {
  const a = await device('a', 'late');
  await a.write('one.md', '1\n');
  await a.write('deep/two.md', '2\n');
  await a.engine.flush();
  const b = await device('b', 'late');
  await waitFor('b has both files', async () => (await b.files()).join() === 'deep/two.md,one.md');
});

test('offline edits to different lines of the same note are merged', async () => {
  const a = await device('a', 'merge');
  const b = await device('b', 'merge');
  await a.write('note.md', 'one\ntwo\nthree\n');
  await waitFor('b has note', async () => (await b.read('note.md')) === 'one\ntwo\nthree\n');

  await b.engine.stop();
  await a.write('note.md', 'ONE (edited on a)\ntwo\nthree\n');
  await a.engine.flush();
  await fsp.writeFile(nodePath.join(b.dir, 'note.md'), 'one\ntwo\nTHREE (edited on b)\n');
  await b.start();

  const merged = 'ONE (edited on a)\ntwo\nTHREE (edited on b)\n';
  await waitFor('b merged', async () => (await b.read('note.md')) === merged);
  await waitFor('a merged', async () => (await a.read('note.md')) === merged);
  assert.deepEqual(await a.files(), ['note.md']);
});

test('conflicting edits keep both versions on every device', async () => {
  const a = await device('a', 'conflict');
  const b = await device('b', 'conflict');
  await a.write('note.md', 'original\n');
  await waitFor('b has note', async () => (await b.read('note.md')) === 'original\n');

  await b.engine.stop();
  await a.write('note.md', 'version from a\n');
  await a.engine.flush();
  await fsp.writeFile(nodePath.join(b.dir, 'note.md'), 'a different version from b\n');
  await b.start();

  await waitFor('both devices have two files', async () => (await a.files()).length === 2 && (await b.files()).length === 2);
  assert.deepEqual(await a.files(), await b.files());
  const copy = (await a.files()).find((f) => f.includes('conflict'))!;
  for (const dev of [a, b]) {
    assert.equal(await dev.read('note.md'), 'version from a\n');
    assert.equal(await dev.read(copy), 'a different version from b\n');
  }
});

test('an offline delete propagates, but an edit beats a concurrent delete', async () => {
  const a = await device('a', 'delete');
  const b = await device('b', 'delete');
  await a.write('gone.md', 'bye\n');
  await a.write('kept.md', 'keep\n');
  await waitFor('b has files', async () => (await b.files()).length === 2);

  await b.engine.stop();
  await fsp.rm(nodePath.join(b.dir, 'gone.md'));
  await fsp.rm(nodePath.join(b.dir, 'kept.md'));
  await a.write('kept.md', 'keep, with an edit\n');
  await a.engine.flush();
  await b.start();

  await waitFor('delete reaches a', async () => (await a.read('gone.md')) === null);
  await waitFor('edited file restored on b', async () => (await b.read('kept.md')) === 'keep, with an edit\n');
  assert.equal(await a.read('kept.md'), 'keep, with an edit\n');
});

test('a wiped server never causes local files to be deleted', async () => {
  const a = await device('a', 'wipe');
  await a.write('precious.md', 'do not lose me\n');
  await a.engine.flush();
  await a.engine.stop();

  const fresh = await startServer('server-fresh');
  try {
    await a.start(fresh.url);
    await a.engine.flush();
    assert.equal(await a.read('precious.md'), 'do not lose me\n');
    // A second device on the fresh server gets the file back from a.
    const c = await device('c', 'wipe', fresh.url);
    await waitFor('c receives file re-uploaded by a', async () => (await c.read('precious.md')) === 'do not lose me\n');
    await c.engine.stop();
    await a.engine.stop();
  } finally {
    await fresh.server.close();
  }
});

test('losing most of the vault locally pauses sync instead of deleting remotely', async () => {
  const a = await device('a', 'mass');
  const b = await device('b', 'mass');
  for (let i = 0; i < 30; i++) await a.write(`n${i}.md`, `note ${i}\n`);
  await waitFor('b has all notes', async () => (await b.files()).length === 30);

  await b.engine.stop();
  for (const f of await b.files()) await fsp.rm(nodePath.join(b.dir, f));
  await b.start();
  await new Promise((r) => setTimeout(r, 300));
  await b.engine.idle();
  assert.equal((await a.files()).length, 30);
});

test('a wrong token is refused', async () => {
  const dir = nodePath.join(root, 'badtoken');
  await fsp.mkdir(dir, { recursive: true });
  let last = '';
  const engine = new SyncEngine({
    url,
    token: 'wrong-token-0123456789',
    vault: 'live',
    device: 'intruder',
    fs: new NodeFS(dir),
    store: new JsonStateStore(nodePath.join(dir, '.vaultsync', 'state.json')),
    onStatus: (status) => (last = status),
  });
  engines.push(engine);
  await engine.start();
  await waitFor('engine reports error', async () => last === 'error');
  const res = await fetch(`${url}/v/live/blob/${'0'.repeat(64)}`, { headers: { Authorization: 'Bearer nope' } });
  assert.equal(res.status, 401);
});

test('with default settings a change arrives within a fraction of a second, even while typing continues', async () => {
  const dirs = ['a', 'b'].map((n) => nodePath.join(root, `speed-${n}`));
  const [ea, eb] = await Promise.all(
    dirs.map(async (dir, i) => {
      await fsp.mkdir(dir, { recursive: true });
      const engine = new SyncEngine({
        url,
        token: TOKEN,
        vault: 'speed',
        device: `speed-${i}`,
        fs: new NodeFS(dir),
        store: new JsonStateStore(nodePath.join(dir, '.vaultsync', 'state.json')),
      });
      engines.push(engine);
      await engine.start();
      return engine;
    }),
  );
  await ea.syncNow();
  await eb.syncNow();
  const read = () => fsp.readFile(nodePath.join(dirs[1], 'typing.md'), 'utf8').catch(() => null);

  // A single save.
  let started = Date.now();
  await fsp.writeFile(nodePath.join(dirs[0], 'typing.md'), 'first\n');
  ea.notifyLocal('typing.md');
  await waitFor('first save arrives', async () => (await read()) === 'first\n', 1000);
  const single = Date.now() - started;

  // Continuous typing: a save every 30 ms for 900 ms, never pausing.
  let text = 'first\n';
  let intermediateSeen = 0;
  started = Date.now();
  while (Date.now() - started < 900) {
    text += 'x';
    await fsp.writeFile(nodePath.join(dirs[0], 'typing.md'), text);
    ea.notifyLocal('typing.md');
    await new Promise((r) => setTimeout(r, 30));
    const got = await read();
    if (got !== null && got !== 'first\n' && got !== text) intermediateSeen++;
  }
  await waitFor('final text arrives', async () => (await read()) === text, 1000);
  console.log(`single save latency: ${single} ms; intermediate versions observed while typing: ${intermediateSeen}`);
  assert.ok(single < 400, `single save took ${single} ms`);
  assert.ok(intermediateSeen > 0, 'receiver saw no updates until typing stopped');
});

test('compaction drops short-lived versions but keeps the vault fully usable', async () => {
  const s = await createSyncServer({ dataDir: nodePath.join(root, 'server-compact'), token: TOKEN, keepAllMs: 0, stableMs: 60_000 });
  await new Promise<void>((resolve) => s.http.listen(0, '127.0.0.1', resolve));
  const compactUrl = `http://127.0.0.1:${(s.http.address() as AddressInfo).port}`;
  try {
    const a = await device('a', 'compact', compactUrl);
    for (let i = 1; i <= 20; i++) {
      await a.write('note.md', `draft ${i}\n`);
      await a.engine.flush();
    }
    await a.write('other.md', 'untouched\n');
    await a.engine.flush();
    await new Promise((r) => setTimeout(r, 20));

    const removed = await s.compact();
    // The first few drafts may be folded together while the device is still connecting.
    assert.ok(removed.versions >= 10, `only ${removed.versions} versions removed`);
    assert.equal(removed.blobs, removed.versions);

    const b = await device('b', 'compact', compactUrl);
    await waitFor('late joiner still gets everything', async () => (await b.read('note.md')) === 'draft 20\n' && (await b.read('other.md')) === 'untouched\n');
    await b.write('note.md', 'draft 21\n');
    await waitFor('editing continues after compaction', async () => (await a.read('note.md')) === 'draft 21\n');
    await a.engine.stop();
    await b.engine.stop();
  } finally {
    await s.close();
  }
});

test('the blob endpoints store, verify and serve contents over HTTP', async () => {
  const auth = { Authorization: `Bearer ${TOKEN}` };
  const body = new TextEncoder().encode('blob body\n');
  const hash = createHash('sha256').update(body).digest('hex');
  const blob = `${url}/v/http/blob/${hash}`;

  const health = await fetch(`${url}/health`);
  assert.equal(health.status, 200);
  assert.equal(await health.text(), 'ok');

  assert.equal((await fetch(blob, { headers: auth })).status, 404);
  assert.equal((await fetch(blob, { method: 'PUT', body })).status, 401);
  assert.equal((await fetch(blob, { method: 'PUT', headers: auth, body: 'something else' })).status, 400);
  // A JSON content type must not make the server parse, and so swallow, the upload.
  const put = await fetch(blob, { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' }, body });
  assert.equal(put.status, 201);

  const head = await fetch(blob, { method: 'HEAD', headers: auth });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-length'), String(body.length));
  const get = await fetch(blob, { headers: auth });
  assert.equal(get.status, 200);
  assert.equal(get.headers.get('content-type'), 'application/octet-stream');
  assert.deepEqual(new Uint8Array(await get.arrayBuffer()), body);

  // Vault names and hashes that could reach outside the blob folder are never looked up.
  assert.equal((await fetch(`${url}/v/bad.name/blob/${hash}`, { headers: auth })).status, 404);
  assert.equal((await fetch(`${url}/v/http/blob/not-a-hash`, { headers: auth })).status, 404);

  const preflight = await fetch(blob, {
    method: 'OPTIONS',
    headers: { Origin: 'app://obsidian.md', 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'authorization' },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
  assert.match(preflight.headers.get('access-control-allow-headers') ?? '', /Authorization/i);
});

test('an upload over the size limit is refused', async () => {
  const s = await createSyncServer({ dataDir: nodePath.join(root, 'server-limit'), token: TOKEN, maxBlobBytes: 16 });
  await new Promise<void>((resolve) => s.http.listen(0, '127.0.0.1', resolve));
  const limitUrl = `http://127.0.0.1:${(s.http.address() as AddressInfo).port}`;
  try {
    const body = new Uint8Array(1024);
    const hash = createHash('sha256').update(body).digest('hex');
    const res = await fetch(`${limitUrl}/v/limit/blob/${hash}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${TOKEN}` },
      body,
    });
    assert.equal(res.status, 413);
    const check = await fetch(`${limitUrl}/v/limit/blob/${hash}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    assert.equal(check.status, 404);
  } finally {
    await s.close();
  }
});
