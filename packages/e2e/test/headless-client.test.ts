// The headless client as a user runs it: `node packages/headless-client/src/main.ts ...` against a
// real server.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { promises as fsp } from 'node:fs';
import * as nodePath from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PASSWORD, api, createHarness, waitFor } from './helpers.ts';
import type { Harness } from './helpers.ts';

const CLI = fileURLToPath(import.meta.resolve('@vaultsync/headless-client/main'));

let h: Harness;
let url: string;
const children: ChildProcess[] = [];

before(async () => {
  h = await createHarness();
  ({ url } = await h.startServer('server'));
  // The user "cli" exists and is an editor of "mirror" and a reader of "library".
  await h.grant(url, 'mirror', 'cli');
  await h.grant(url, 'library', 'cli', 'reader');
});

after(async () => {
  for (const child of children) child.kill('SIGKILL');
  await h.cleanup();
});

interface Run {
  child: ChildProcess;
  stdout: () => string;
  stderr: () => string;
  exit: Promise<number | null>;
}

/** Start the client with a clean environment: nothing of the developer's own leaks in. */
function start(args: string[], env: Record<string, string> = {}, input?: string): Run {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('VAULTSYNC_')));
  // Started in a temporary folder, so a settings file at the repository root is not read either.
  const child = spawn(process.execPath, [CLI, ...args], { cwd: h.root, env: { ...clean, ...env } });
  children.push(child);
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => (stdout += chunk));
  child.stderr.on('data', (chunk) => (stderr += chunk));
  child.stdin.end(input ?? '');
  const exit = new Promise<number | null>((resolve) => child.on('close', (code) => resolve(code)));
  return { child, stdout: () => stdout, stderr: () => stderr, exit };
}

async function run(args: string[], env: Record<string, string> = {}, input?: string) {
  const r = start(args, env, input);
  const code = await r.exit;
  return { code, stdout: r.stdout(), stderr: r.stderr() };
}

const folder = async (name: string): Promise<string> => {
  const dir = nodePath.join(h.root, name);
  await fsp.mkdir(dir, { recursive: true });
  return dir;
};
const credentials = (dir: string): string => nodePath.join(dir, '.vaultsync', 'credentials.json');
const exists = (file: string): Promise<boolean> => fsp.access(file).then(() => true, () => false);

test('login saves a token readable only by the owner and prints the vaults with roles', async () => {
  const dir = await folder('login-ok');
  const res = await run(['login', '--url', url, '--user', 'cli', '--dir', dir, '--device', 'mirror-box'], {
    VAULTSYNC_PASSWORD: PASSWORD,
  });
  assert.equal(res.code, 0, res.stderr);
  assert.match(res.stdout, /Signed in .* as cli/);
  assert.match(res.stdout, /^\s+mirror\s+editor$/m);
  assert.match(res.stdout, /^\s+library\s+reader$/m);

  const stat = await fsp.stat(credentials(dir));
  assert.equal(stat.mode & 0o777, 0o600);
  const text = await fsp.readFile(credentials(dir), 'utf8');
  const saved = JSON.parse(text);
  assert.deepEqual(Object.keys(saved).sort(), ['token', 'url', 'user']);
  assert.deepEqual({ url: saved.url, user: saved.user }, { url, user: 'cli' });
  assert.ok(!text.includes(PASSWORD), 'the password is not saved');
  assert.ok(!(res.stdout + res.stderr).includes(PASSWORD), 'the password is not printed');
  assert.ok(!(res.stdout + res.stderr).includes(saved.token), 'the token is not printed');

  // The token is a working device token bound to the given device name.
  const me = await api(url, 'GET', '/api/me', saved.token);
  assert.equal(me.status, 200);
  assert.deepEqual({ name: me.body.name, device: me.body.device }, { name: 'cli', device: 'mirror-box' });
});

test('login reads the password from standard input when the variable is not set', async () => {
  const dir = await folder('login-prompt');
  const res = await run(['login', '--url', url, '--user', 'cli', '--dir', dir, '--device', 'prompted'], {}, `${PASSWORD}\n`);
  assert.equal(res.code, 0, res.stderr);
  assert.match(res.stderr, /Password: /);
  assert.ok(!(res.stdout + res.stderr).includes(PASSWORD), 'what was typed is not echoed');
  assert.ok(await exists(credentials(dir)));
});

test('login with a wrong password says so, saves nothing and exits with status 1', async () => {
  const dir = await folder('login-wrong');
  const res = await run(['login', '--url', url, '--user', 'cli', '--dir', dir], { VAULTSYNC_PASSWORD: 'not-the-password' });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /wrong username or password/);
  assert.equal(await exists(credentials(dir)), false);
  assert.equal(await exists(nodePath.join(dir, '.vaultsync')), false);
});

test('login without its required options prints the usage and exits with status 1', async () => {
  const res = await run(['login', '--url', url], { VAULTSYNC_PASSWORD: PASSWORD });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /^usage:/);
});

test('a folder that is not signed in gets the usage, which names login, and status 1', async () => {
  const dir = await folder('not-signed-in');
  const res = await run(['--url', url, '--vault', 'mirror', '--dir', dir]);
  assert.equal(res.code, 1);
  assert.match(res.stderr, /^usage:/);
  assert.match(res.stderr, /main\.ts login --url/);
  assert.equal(res.stdout, '');
});

test('the former shared token is not accepted, as an option or from the environment', async () => {
  const dir = await folder('old-token');
  const option = await run(['--url', url, '--vault', 'mirror', '--dir', dir, '--token', 'shared']);
  assert.equal(option.code, 1);
  assert.match(option.stderr, /usage:/);

  const variable = await run(['--url', url, '--vault', 'mirror', '--dir', dir], { VAULTSYNC_TOKEN: 'shared' });
  assert.equal(variable.code, 1);
  assert.match(variable.stderr, /^usage:/);
});

test('a signed-in folder syncs both ways and stops cleanly on SIGINT', async () => {
  const dir = await folder('mirror-run');
  await fsp.writeFile(nodePath.join(dir, 'from-cli.md'), 'written before the start\n');
  const signedIn = await run(['login', '--url', url, '--user', 'cli', '--dir', dir, '--device', 'runner'], {
    VAULTSYNC_PASSWORD: PASSWORD,
  });
  assert.equal(signedIn.code, 0, signedIn.stderr);

  const other = await h.device('other', 'mirror', url);
  await other.write('from-other.md', 'hello from another device\n');

  const client = start(['--url', url, '--vault', 'mirror', '--dir', dir]);
  const read = (path: string) => fsp.readFile(nodePath.join(dir, path), 'utf8').catch(() => null);
  await waitFor('the other device’s file arrives in the folder', async () => (await read('from-other.md')) === 'hello from another device\n', 15_000);
  await waitFor('the folder’s file reaches the other device', async () => (await other.read('from-cli.md')) === 'written before the start\n', 15_000);
  await waitFor('the client reports being in sync', () => client.stdout().includes('[idle]'));

  // A change made by another program while the client runs.
  await fsp.writeFile(nodePath.join(dir, 'live.md'), 'written while running\n');
  await waitFor('the live change reaches the other device', async () => (await other.read('live.md')) === 'written while running\n', 15_000);

  // The credentials are not synced and not disturbed.
  assert.deepEqual(await other.files(), ['from-cli.md', 'from-other.md', 'live.md']);
  assert.ok(await exists(credentials(dir)));

  client.child.kill('SIGINT');
  assert.equal(await client.exit, 0);
  assert.match(client.stdout(), /\[stopped\]/);
  assert.ok(await exists(nodePath.join(dir, '.vaultsync', 'state.json')), 'the state is saved on the way out');
});

test('VAULTSYNC_DEVICE_TOKEN is used when it is set', async () => {
  const dir = await folder('env-token');
  const token = await h.signIn(url, 'cli', 'env-device');
  const other = await h.device('other2', 'mirror', url);
  await other.write('for-env.md', 'via the environment\n');

  const client = start(['--url', url, '--vault', 'mirror', '--dir', dir], { VAULTSYNC_DEVICE_TOKEN: token });
  await waitFor(
    'the file arrives',
    async () => (await fsp.readFile(nodePath.join(dir, 'for-env.md'), 'utf8').catch(() => null)) === 'via the environment\n',
    15_000,
  );
  assert.equal(await exists(credentials(dir)), false, 'nothing is saved for a token from the environment');
  client.child.kill('SIGTERM');
  assert.equal(await client.exit, 0);
});

test('logout revokes the token on the server and deletes it', async () => {
  const dir = await folder('logout-ok');
  await run(['login', '--url', url, '--user', 'cli', '--dir', dir, '--device', 'leaving'], { VAULTSYNC_PASSWORD: PASSWORD });
  const { token } = JSON.parse(await fsp.readFile(credentials(dir), 'utf8'));
  assert.equal((await api(url, 'GET', '/api/me', token)).status, 200);

  const res = await run(['logout', '--dir', dir]);
  assert.equal(res.code, 0, res.stderr);
  assert.match(res.stdout, /revoked and deleted/);
  assert.equal(await exists(credentials(dir)), false);
  assert.equal((await api(url, 'GET', '/api/me', token)).status, 401, 'the server no longer accepts the token');

  const again = await run(['logout', '--dir', dir]);
  assert.equal(again.code, 0);
  assert.match(again.stdout, /Not signed in/);
});

test('logout deletes the credentials even when the server is down, and says the token was not revoked', async () => {
  const down = await h.startServer('server-going-down');
  await h.grant(down.url, 'mirror', 'cli');
  const dir = await folder('logout-down');
  const signedIn = await run(['login', '--url', down.url, '--user', 'cli', '--dir', dir], { VAULTSYNC_PASSWORD: PASSWORD });
  assert.equal(signedIn.code, 0, signedIn.stderr);
  await fsp.writeFile(nodePath.join(dir, 'note.md'), 'stays\n');
  await down.server.close();

  const res = await run(['logout', '--dir', dir]);
  assert.match(res.stderr, /could not be revoked on the server/);
  assert.equal(await exists(credentials(dir)), false);
  assert.equal(await fsp.readFile(nodePath.join(dir, 'note.md'), 'utf8'), 'stays\n');
  assert.equal(res.code, 0);
});
