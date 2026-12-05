// The development commands (scripts/dev.mjs), run as a developer runs them.
//
// These start compilers in watch mode on the real packages, which rewrite the
// compiled output the other tests import. That is why this file lives in its own
// folder and runs after the rest of the suite, never beside it.

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, promises as fsp } from 'node:fs';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import * as nodePath from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { api, createHarness, waitFor } from '../helpers.ts';
import type { Harness } from '../helpers.ts';

const REPO = nodePath.join(nodePath.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const DEV = nodePath.join(REPO, 'scripts', 'dev.mjs');
const POSIX = process.platform !== 'win32';

let h: Harness;
let emptyEnv: string;
const sessions: ChildProcess[] = [];

before(async () => {
  h = await createHarness();
  // Named as the settings file, so a developer's own .env at the repository root is not read.
  emptyEnv = nodePath.join(h.root, 'empty.env');
  await fsp.writeFile(emptyEnv, '');
});

after(async () => {
  for (const child of sessions) child.kill('SIGKILL');
  await h.cleanup();
});

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

interface Session {
  child: ChildProcess;
  output: () => string;
  exit: Promise<number | null>;
  /** Every process the command started, directly or not. */
  descendants: () => number[];
}

function dev(args: string[], env: Record<string, string> = {}): Session {
  const clean = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('VAULTSYNC_') && key !== 'PORT'),
  );
  const child = spawn(process.execPath, [DEV, ...args], {
    cwd: REPO,
    env: { ...clean, VAULTSYNC_ENV_FILE: emptyEnv, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  sessions.push(child);
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  const exit = new Promise<number | null>((resolve) => child.on('close', (code) => resolve(code)));
  const below = (pid: number): number[] => {
    let found: number[] = [];
    try {
      found = execFileSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' }).split('\n').filter(Boolean).map(Number);
    } catch {
      // pgrep exits with 1 when there are none
    }
    return found.flatMap((p) => [p, ...below(p)]);
  };
  return { child, output: () => output, exit, descendants: () => below(child.pid!) };
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const count = (text: string, pattern: RegExp): number => text.match(pattern)?.length ?? 0;

test('yarn dev brings up the server and the dashboard, restarts on a change, and stops cleanly', async () => {
  const port = await freePort();
  const data = nodePath.join(h.root, 'dev-data');
  const session = dev(['server', 'dashboard'], { PORT: String(port), VAULTSYNC_DATA: data, VAULTSYNC_ADMIN_PASSWORD: 'dev-password-0123' });
  const url = `http://127.0.0.1:${port}`;

  await waitFor('the server to listen', () => /\[server\] vaultsync server listening/.test(session.output()), 60_000);
  await waitFor('the dashboard to be built', () => /\[dashboard\] dashboard rebuilt/.test(session.output()), 60_000);
  assert.equal((await fetch(`${url}/health`)).status, 200);
  assert.equal((await fetch(`${url}/admin/`)).status, 200);
  const signIn = await api(url, 'POST', '/api/auth/login', null, { username: 'admin', password: 'dev-password-0123', device: 'd' });
  assert.equal(signIn.status, 200);

  // Every line says which part it came from.
  const lines = session.output().split('\n').filter(Boolean);
  assert.ok(lines.every((line) => /^\[(core|server|dashboard)\] /.test(line)), lines.find((line) => !/^\[/.test(line)));
  assert.ok(lines.some((line) => line.startsWith('[core] ')));

  // A compiled file the server loaded changes (as the compiler would change it): the server restarts.
  const compiled = nodePath.join(REPO, 'packages', 'server', 'dist', 'health', 'health.controller.js');
  const now = new Date();
  await fsp.utimes(compiled, now, now);
  await waitFor('the server to restart', () => count(session.output(), /vaultsync server listening/g) >= 2, 30_000);
  await waitFor('the restarted server to answer', async () => (await fetch(`${url}/health`).catch(() => null))?.status === 200, 10_000);
  // The dashboard bundle is not rebuilt for that, and the session goes on.
  assert.equal(count(session.output(), /dashboard rebuilt/g), 1);

  const started = POSIX ? session.descendants() : [];
  if (POSIX) assert.ok(started.length >= 4, `expected the compilers, the builder and the server, found ${started.length}`);
  session.child.kill('SIGINT');
  assert.equal(await session.exit, 0);
  await waitFor('the port to be free', async () => (await fetch(`${url}/health`).catch(() => null)) === null, 10_000);
  await waitFor('every process to be gone', () => started.every((pid) => !alive(pid)), 10_000);

  // What it leaves behind is an ordinary build: the server starts from it.
  assert.ok(existsSync(nodePath.join(REPO, 'packages', 'server', 'dist', 'main.js')));
  assert.ok(existsSync(nodePath.join(REPO, 'packages', 'dashboard', 'dist', 'index.html')));
});

test('yarn dev ends at once, with a hint, when the server cannot start for lack of settings', async () => {
  const noPassword = dev(['server', 'dashboard'], { PORT: String(await freePort()), VAULTSYNC_DATA: nodePath.join(h.root, 'never-created') });
  assert.equal(await noPassword.exit, 1);
  assert.match(noPassword.output(), /needs an administrator password/);
  assert.match(noPassword.output(), /\.env/);
  assert.ok(!existsSync(nodePath.join(h.root, 'never-created')));

  const badPort = dev(['server'], { PORT: '80a', VAULTSYNC_ADMIN_PASSWORD: 'dev-password-0123', VAULTSYNC_DATA: nodePath.join(h.root, 'never-created') });
  assert.equal(await badPort.exit, 1);
  assert.match(badPort.output(), /PORT: "80a" is not a port number/);

  const unknown = dev(['server', 'elsewhere']);
  assert.equal(await unknown.exit, 1);
  assert.match(unknown.output(), /unknown part "elsewhere"/);
});

test('yarn dev:plugin installs each build into the development vault and touches nothing else there', async () => {
  const vault = nodePath.join(h.root, 'dev-vault');
  const folder = nodePath.join(vault, '.obsidian', 'plugins', 'vaultsync');
  await fsp.mkdir(folder, { recursive: true });
  await fsp.writeFile(nodePath.join(folder, 'data.json'), '{"token":"a-signed-in-token"}');
  await fsp.writeFile(nodePath.join(folder, 'sync-state.json'), '{"epoch":"e","seq":7,"files":{}}');
  await fsp.writeFile(nodePath.join(vault, 'note.md'), 'a note\n');

  const session = dev(['plugin'], { VAULTSYNC_DEV_VAULT: vault });
  await waitFor('the plugin to be installed', () => /\[plugin\] plugin rebuilt and installed into/.test(session.output()), 60_000);
  assert.deepEqual((await fsp.readdir(folder)).sort(), ['.hotreload', 'data.json', 'main.js', 'manifest.json', 'sync-state.json']);
  assert.equal(await fsp.readFile(nodePath.join(folder, 'manifest.json'), 'utf8'), await fsp.readFile(nodePath.join(REPO, 'packages', 'plugin', 'manifest.json'), 'utf8'));
  assert.deepEqual(await fsp.readFile(nodePath.join(folder, 'main.js')), await fsp.readFile(nodePath.join(REPO, 'packages', 'plugin', 'dist', 'main.js')));
  assert.equal(await fsp.readFile(nodePath.join(folder, 'data.json'), 'utf8'), '{"token":"a-signed-in-token"}');
  assert.equal(await fsp.readFile(nodePath.join(folder, 'sync-state.json'), 'utf8'), '{"epoch":"e","seq":7,"files":{}}');
  assert.deepEqual((await fsp.readdir(vault)).sort(), ['.obsidian', 'note.md']);

  session.child.kill('SIGINT');
  assert.equal(await session.exit, 0);
});

test('yarn dev:plugin without a vault builds only, and refuses a folder that is not a vault', async () => {
  const session = dev(['plugin']);
  await waitFor('the plugin to be built', () => /\[plugin\] plugin rebuilt$/m.test(session.output()), 60_000);
  assert.match(session.output(), /no development vault is set/);
  assert.ok(!/installed into/.test(session.output()));
  session.child.kill('SIGINT');
  assert.equal(await session.exit, 0);

  const plain = nodePath.join(h.root, 'not-a-vault');
  await fsp.mkdir(plain);
  const refused = dev(['plugin'], { VAULTSYNC_DEV_VAULT: plain });
  assert.equal(await refused.exit, 1);
  assert.match(refused.output(), /is not an Obsidian vault/);
  assert.deepEqual(await fsp.readdir(plain), [], 'nothing was created in it');

  const missing = dev(['plugin'], { VAULTSYNC_DEV_VAULT: nodePath.join(h.root, 'no-such-folder') });
  assert.equal(await missing.exit, 1);
  assert.match(missing.output(), /is not a folder/);
  assert.ok(!existsSync(nodePath.join(h.root, 'no-such-folder')));
});

test('a release build of the plugin is the same with a development vault configured, and writes nothing to it', async () => {
  const vault = nodePath.join(h.root, 'untouched-vault');
  await fsp.mkdir(nodePath.join(vault, '.obsidian'), { recursive: true });
  const build = (env: Record<string, string>) => {
    execFileSync(process.execPath, ['esbuild.config.mjs'], { cwd: nodePath.join(REPO, 'packages', 'plugin'), env: { ...process.env, ...env }, stdio: 'ignore' });
    return fsp.readFile(nodePath.join(REPO, 'packages', 'plugin', 'dist', 'main.js'));
  };
  const without = await build({});
  const withVault = await build({ VAULTSYNC_DEV_VAULT: vault });
  assert.deepEqual(withVault, without);
  assert.deepEqual(await fsp.readdir(nodePath.join(vault, '.obsidian')), []);
});

test('yarn dev:client passes its arguments through and syncs', async () => {
  const { url } = await h.startServer('server-for-dev-client');
  await h.grant(url, 'devvault', 'devuser');
  const token = await h.signIn(url, 'devuser', 'dev-client');
  const folder = nodePath.join(h.root, 'dev-client-folder');
  await fsp.mkdir(folder);
  await fsp.writeFile(nodePath.join(folder, 'note.md'), 'from the dev client\n');

  const session = dev(['client', '--url', url, '--vault', 'devvault', '--dir', folder], { VAULTSYNC_DEVICE_TOKEN: token });
  await waitFor('the client to sync', () => /\[client\] \[idle\]/.test(session.output()), 60_000);
  const other = await h.device('other', 'devvault', url, { user: 'devuser' });
  await waitFor('the note reaches another device', async () => (await other.read('note.md')) === 'from the dev client\n');
  session.child.kill('SIGINT');
  assert.equal(await session.exit, 0);
});
