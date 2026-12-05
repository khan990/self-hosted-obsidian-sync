// Settings from `.env` and the environment: the loader and the schema on their
// own, then the real server and client processes started in a folder that holds
// a settings file, then the example file and the check command.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, promises as fsp } from 'node:fs';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import * as nodePath from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ConfigError,
  defineSection,
  describe,
  exampleFile,
  flag,
  integer,
  loadEnv,
  notices,
  port,
  readSection,
  sectionIsOn,
  text,
  url,
} from '@vaultsync/core/env';
import { alsoKnown, clientSection, sections, serverSection } from '@vaultsync/core/settings';
import { createSyncServer } from '@vaultsync/server';
import { ADMIN, PASSWORD, api, createHarness, waitFor } from './helpers.ts';
import type { Harness } from './helpers.ts';

const REPO = nodePath.join(nodePath.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SERVER_MAIN = nodePath.join(nodePath.dirname(fileURLToPath(import.meta.resolve('@vaultsync/server'))), 'main.js');
const CLIENT_MAIN = fileURLToPath(import.meta.resolve('@vaultsync/headless-client/main'));
const CHECK = nodePath.join(REPO, 'scripts', 'env-check.mjs');

let h: Harness;
let count = 0;
const children: ChildProcess[] = [];

before(async () => {
  h = await createHarness();
});

after(async () => {
  for (const child of children) child.kill('SIGKILL');
  await h.cleanup();
});

/** A new empty folder, optionally with a `.env` holding these lines. */
async function folder(env?: string[]): Promise<string> {
  const dir = nodePath.join(h.root, `env-${++count}`);
  await fsp.mkdir(dir, { recursive: true });
  if (env) await fsp.writeFile(nodePath.join(dir, '.env'), env.join('\n') + '\n', { mode: 0o600 });
  // As a process started there sees it: on macOS the temporary folder is behind a symbolic link.
  return fsp.realpath(dir);
}

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.listen(0, '127.0.0.1', () => {
      const { port: free } = probe.address() as AddressInfo;
      probe.close(() => resolve(free));
    });
  });
}

interface Run {
  child: ChildProcess;
  output: () => string;
  exit: Promise<number | null>;
}

/** Start a program in `cwd` with none of the developer's own settings in its environment. */
function start(program: string, args: string[], cwd: string, env: Record<string, string> = {}): Run {
  const clean = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('VAULTSYNC_') && key !== 'PORT'),
  );
  const child = spawn(process.execPath, [program, ...args], { cwd, env: { ...clean, ...env } });
  children.push(child);
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  child.stdin.end();
  const exit = new Promise<number | null>((resolve) => child.on('close', (code) => resolve(code)));
  return { child, output: () => output, exit };
}

async function finished(program: string, args: string[], cwd: string, env: Record<string, string> = {}) {
  const run = start(program, args, cwd, env);
  return { code: await run.exit, output: run.output() };
}

function problemsOf(read: () => unknown): string[] {
  try {
    read();
  } catch (err) {
    assert.ok(err instanceof ConfigError, String(err));
    return err.problems;
  }
  return assert.fail('expected the settings to be refused');
}

// ---------------------------------------------------------------- the loader

test('the file in the working directory is read, a parent\'s is not, and the environment wins', async () => {
  const dir = await folder(['PORT=9100', 'VAULTSYNC_DATA=/srv/from-file', 'OTHER_TOOL=1']);
  const fromFile = loadEnv({ cwd: dir, env: {} });
  assert.equal(fromFile.file, nodePath.join(dir, '.env'));
  assert.deepEqual([fromFile.values.PORT, fromFile.sources.PORT], ['9100', 'file']);

  const overridden = loadEnv({ cwd: dir, env: { PORT: '9200' } });
  assert.deepEqual([overridden.values.PORT, overridden.sources.PORT], ['9200', 'environment']);
  assert.deepEqual([overridden.values.VAULTSYNC_DATA, overridden.sources.VAULTSYNC_DATA], ['/srv/from-file', 'file']);

  const child = nodePath.join(dir, 'child');
  await fsp.mkdir(child);
  assert.deepEqual(loadEnv({ cwd: child, env: {} }), { values: {}, sources: {}, file: null });

  const before = { ...process.env };
  loadEnv({ cwd: dir });
  assert.deepEqual({ ...process.env }, before, 'the process environment is left alone');
});

test('VAULTSYNC_ENV_FILE names another file, which must exist', async () => {
  const dir = await folder();
  await fsp.writeFile(nodePath.join(dir, 'prod.env'), 'PORT=9300\n');
  const named = loadEnv({ cwd: dir, env: { VAULTSYNC_ENV_FILE: 'prod.env' } });
  assert.equal(named.file, nodePath.join(dir, 'prod.env'));
  assert.equal(named.values.PORT, '9300');

  const problems = problemsOf(() => loadEnv({ cwd: dir, env: { VAULTSYNC_ENV_FILE: 'missing.env' } }));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /VAULTSYNC_ENV_FILE/);
  assert.ok(problems[0].includes(nodePath.join(dir, 'missing.env')));
});

// ---------------------------------------------------------------- the schema

const loaded = (values: Record<string, string>, file = '/somewhere/.env') => ({
  values,
  sources: Object.fromEntries(Object.keys(values).map((name) => [name, 'file' as const])),
  file,
});

test('values are typed, defaults apply, and an empty value counts as not set', () => {
  const settings = readSection(serverSection, loaded({ PORT: '9100', VAULTSYNC_DATA: '   ', VAULTSYNC_ADMIN_USER: '' }));
  assert.deepEqual(settings, {
    VAULTSYNC_ADMIN_PASSWORD: undefined,
    VAULTSYNC_ADMIN_USER: 'admin',
    VAULTSYNC_DATA: './data',
    PORT: 9100,
  });
});

test('every kind refuses what it cannot use, and all problems are reported together', () => {
  const section = defineSection({
    name: 'kinds',
    title: 'Kinds',
    variables: {
      A_PORT: port({ description: 'a port' }),
      A_COUNT: integer({ description: 'a count', min: 1, max: 10 }),
      A_URL: url({ description: 'an address' }),
      A_FLAG: flag({ description: 'a switch' }),
      A_NAME: text({ description: 'a name', pattern: /^[a-z]+$/, hint: 'lowercase letters' }),
      A_MUST: text({ description: 'must be there', required: true }),
    },
  });
  const good = readSection(section, loaded({ A_PORT: '443', A_COUNT: '7', A_URL: 'https://sync.example.com/', A_FLAG: 'Yes', A_NAME: 'mira', A_MUST: 'x' }));
  assert.deepEqual(good, { A_PORT: 443, A_COUNT: 7, A_URL: 'https://sync.example.com', A_FLAG: true, A_NAME: 'mira', A_MUST: 'x' });

  for (const bad of ['80a', '0', '65536', '-1', '80.5', '99999']) {
    assert.equal(problemsOf(() => readSection(section, loaded({ A_PORT: bad, A_MUST: 'x' }))).length, 1, `port ${bad}`);
  }
  const problems = problemsOf(() =>
    readSection(section, loaded({ A_PORT: '80a', A_COUNT: '11', A_URL: 'ftp://x', A_FLAG: 'maybe', A_NAME: 'Mira' })),
  );
  assert.deepEqual(problems, [
    'A_PORT: "80a" is not a port number (1 to 65535) [from .env]',
    'A_COUNT: "11" is not a whole number from 1 to 10 [from .env]',
    'A_URL: "ftp://x" is not an http:// or https:// address [from .env]',
    'A_FLAG: "maybe" is not true or false [from .env]',
    'A_NAME: "Mira" is not lowercase letters [from .env]',
    'A_MUST: is required and not set',
  ]);
  const fromEnvironment = { values: { A_PORT: 'x', A_MUST: 'y' }, sources: { A_PORT: 'environment' as const, A_MUST: 'environment' as const }, file: null };
  assert.deepEqual(problemsOf(() => readSection(section, fromEnvironment)), ['A_PORT: "x" is not a port number (1 to 65535) [from the environment]']);
});

test('a secret is never shown, in a problem or in the report', () => {
  const section = defineSection({
    name: 'secrets',
    title: 'Secrets',
    variables: { A_SECRET: text({ description: 'a secret', secret: true, pattern: /^\d+$/, hint: 'digits' }) },
  });
  const settings = loaded({ A_SECRET: 'hunter2-hunter2' });
  const problems = problemsOf(() => readSection(section, settings));
  assert.deepEqual(problems, ['A_SECRET: (set, 15 characters) is not digits [from .env]']);
  const report = describe([section], settings);
  assert.equal(report.ok, false);
  assert.ok(!report.text.includes('hunter2'), report.text);
  assert.match(report.text, /A_SECRET = \(set, 15 characters\)/);
});

test('an optional section is off when untouched, on when filled in, and refused when half filled', () => {
  const workspaces = defineSection({
    name: 'workspaces',
    title: 'Obsidian in the browser',
    optional: true,
    variables: {
      WS_HOST: text({ description: 'host', required: true }),
      WS_IMAGE: text({ description: 'image', required: true }),
      WS_MEMORY: text({ description: 'memory', default: '2g' }),
    },
  });

  // Nothing provided: off, nothing to set up, nothing to complain about. A default does not switch it on.
  const untouched = loaded({ PORT: '9100' });
  assert.equal(sectionIsOn(workspaces, untouched), false);
  assert.equal(readSection(workspaces, untouched), null);
  assert.deepEqual(notices([workspaces], untouched), []);
  assert.match(describe([workspaces], untouched).text, /Obsidian in the browser \(optional\): off/);
  assert.equal(describe([workspaces], untouched).ok, true);

  // Fully provided: on, with its values and the default.
  const full = loaded({ WS_HOST: 'obsidian.example.com', WS_IMAGE: 'lscr.io/linuxserver/obsidian:1.2.3' });
  assert.deepEqual(readSection(workspaces, full), { WS_HOST: 'obsidian.example.com', WS_IMAGE: 'lscr.io/linuxserver/obsidian:1.2.3', WS_MEMORY: '2g' });
  assert.match(describe([workspaces], full).text, /\(optional\): on/);

  // Half provided: a mistake, named.
  const half = loaded({ WS_MEMORY: '4g', WS_HOST: 'obsidian.example.com' });
  const problems = problemsOf(() => readSection(workspaces, half));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^workspaces: WS_HOST, WS_MEMORY are set, so this part is switched on, but WS_IMAGE is missing\./);
  assert.equal(describe([workspaces], half).ok, false);
});

test('with a switch variable, only that variable turns the section on', () => {
  const workspaces = defineSection({
    name: 'workspaces',
    title: 'Obsidian in the browser',
    optional: true,
    switch: 'WS_ORIGIN',
    variables: {
      WS_ORIGIN: url({ description: 'origin', required: true }),
      WS_MEMORY: text({ description: 'memory', default: '2g' }),
    },
  });
  const stray = loaded({ WS_MEMORY: '4g' });
  assert.equal(readSection(workspaces, stray), null);
  assert.deepEqual(notices([workspaces], stray), ['WS_MEMORY is ignored: the workspaces part is off until WS_ORIGIN is set.']);
  assert.deepEqual(readSection(workspaces, loaded({ WS_ORIGIN: 'https://obsidian.example.com', WS_MEMORY: '4g' })), {
    WS_ORIGIN: 'https://obsidian.example.com',
    WS_MEMORY: '4g',
  });
});

test('undeclared variables are ignored, with a notice for the ones that look like ours', () => {
  const settings = loaded({ COMPOSE_PROJECT_NAME: 'vaultsync', VAULTSYNC_DATAA: '/srv/data', VAULTSYNC_TOKEN: 'old', VAULTSYNC_ENV_FILE: 'x' });
  assert.equal(readSection(serverSection, settings).VAULTSYNC_DATA, './data');
  const found = notices(sections, settings, alsoKnown);
  assert.equal(found.length, 1);
  assert.match(found[0], /^VAULTSYNC_DATAA is not a setting/);
  assert.deepEqual(notices(sections, loaded({ COMPOSE_PROJECT_NAME: 'vaultsync' }), alsoKnown), []);
});

test('the client section does not stop the server, and the reverse', () => {
  const settings = loaded({ VAULTSYNC_URL: 'not an address', PORT: '9100' });
  assert.equal(readSection(serverSection, settings).PORT, 9100);
  assert.deepEqual(problemsOf(() => readSection(clientSection, settings)), [
    'VAULTSYNC_URL: "not an address" is not an http:// or https:// address [from .env]',
  ]);
});

// ---------------------------------------------------------------- the server process

async function startedServer(cwd: string, env: Record<string, string> = {}): Promise<Run> {
  const run = start(SERVER_MAIN, [], cwd, env);
  await waitFor('the server to listen', () => /listening on :\d+/.test(run.output()), 10_000);
  return run;
}

test('the server takes its settings from .env, and the environment overrides them', async () => {
  const filePort = await freePort();
  const secret = 'a-password-kept-in-the-file';
  const dir = await folder([`PORT=${filePort}`, 'VAULTSYNC_DATA=./vault-data', `VAULTSYNC_ADMIN_PASSWORD=${secret}`, 'VAULTSYNC_ADMIN_USER=root', 'COMPOSE_PROJECT_NAME=x']);

  const first = await startedServer(dir);
  const signIn = (p: number) => api(`http://127.0.0.1:${p}`, 'POST', '/api/auth/login', null, { username: 'root', password: secret, device: 'd' });
  assert.equal((await signIn(filePort)).status, 200);
  assert.ok(existsSync(nodePath.join(dir, 'vault-data', 'vaultsync.db')), 'the data folder from the file is used');
  // The log names the file and holds none of its values.
  assert.ok(first.output().includes(`settings read from ${nodePath.join(dir, '.env')}`), first.output());
  assert.ok(!first.output().includes(secret));
  assert.ok(!/COMPOSE_PROJECT_NAME|not a setting/.test(first.output()), 'another tool\'s variable is not mentioned');
  assert.ok(!/can be read by other users/.test(first.output()), 'the file is private');
  first.child.kill('SIGTERM');
  await first.exit;

  const otherPort = await freePort();
  await fsp.chmod(nodePath.join(dir, '.env'), 0o644);
  const second = await startedServer(dir, { PORT: String(otherPort) });
  assert.equal((await signIn(otherPort)).status, 200);
  assert.match(second.output(), /can be read by other users.*chmod 600/);
  second.child.kill('SIGTERM');
  await second.exit;
});

test('the server refuses invalid settings before it creates anything', async () => {
  for (const bad of ['80a', '99999']) {
    const dir = await folder([`PORT=${bad}`, 'VAULTSYNC_ADMIN_PASSWORD=a-long-enough-password', 'VAULTSYNC_DATA=./vault-data']);
    const run = await finished(SERVER_MAIN, [], dir);
    assert.equal(run.code, 1);
    assert.match(run.output, new RegExp(`PORT: "${bad}" is not a port number \\(1 to 65535\\) \\[from \\.env\\]`));
    assert.ok(!run.output.includes('a-long-enough-password'));
    assert.ok(!existsSync(nodePath.join(dir, 'vault-data')), 'no data folder was created');
  }
  const missing = await finished(SERVER_MAIN, [], await folder(), { VAULTSYNC_ENV_FILE: 'nowhere.env' });
  assert.equal(missing.code, 1);
  assert.match(missing.output, /VAULTSYNC_ENV_FILE: the file .*nowhere\.env does not exist/);
});

test('the server notices a misspelt setting and still starts', async () => {
  const dir = await folder([`PORT=${await freePort()}`, 'VAULTSYNC_ADMIN_PASSWORD=a-long-enough-password', 'VAULTSYNC_DATAA=./elsewhere']);
  const run = await startedServer(dir);
  assert.match(run.output(), /VAULTSYNC_DATAA is not a setting this version knows/);
  assert.ok(existsSync(nodePath.join(dir, 'data')), 'the default data folder is used');
  assert.ok(!existsSync(nodePath.join(dir, 'elsewhere')));
  run.child.kill('SIGTERM');
  await run.exit;
});

test('a server created from code reads no variables and no file', async () => {
  const dir = await folder(['VAULTSYNC_DATA=./from-file', 'PORT=1']);
  const previous = { cwd: process.cwd(), data: process.env.VAULTSYNC_DATA, port: process.env.PORT };
  process.chdir(dir);
  process.env.VAULTSYNC_DATA = nodePath.join(dir, 'from-environment');
  process.env.PORT = '2';
  try {
    const server = await createSyncServer({ dataDir: nodePath.join(dir, 'from-options'), admin: ADMIN });
    await new Promise<void>((resolve) => server.http.listen(0, '127.0.0.1', resolve));
    assert.ok((server.http.address() as AddressInfo).port > 2);
    await server.close();
  } finally {
    process.chdir(previous.cwd);
    if (previous.data === undefined) delete process.env.VAULTSYNC_DATA;
    else process.env.VAULTSYNC_DATA = previous.data;
    if (previous.port === undefined) delete process.env.PORT;
    else process.env.PORT = previous.port;
  }
  assert.deepEqual((await fsp.readdir(dir)).sort(), ['.env', 'from-options']);
});

// ---------------------------------------------------------------- the client process

test('the client can be configured entirely from .env, and an option beats its variable', async () => {
  const { url: serverUrl } = await h.startServer('server-for-client');
  await h.grant(serverUrl, 'envvault', 'envuser');
  const synced = await folder();
  const dir = await folder([
    `VAULTSYNC_URL=${serverUrl}`,
    'VAULTSYNC_USER=envuser',
    `VAULTSYNC_DIR=${synced}`,
    `VAULTSYNC_PASSWORD=${PASSWORD}`,
    'VAULTSYNC_DEVICE=env-device',
    'VAULTSYNC_VAULT=no-such-vault',
  ]);

  // login with no options at all, and without being asked for the password
  const login = await finished(CLIENT_MAIN, ['login'], dir);
  assert.equal(login.code, 0, login.output);
  assert.match(login.output, /envvault/);
  const saved = await fsp.readFile(nodePath.join(synced, '.vaultsync', 'credentials.json'), 'utf8');
  assert.ok(!saved.includes(PASSWORD));

  // The vault from the file does not exist; the one on the command line wins.
  await fsp.writeFile(nodePath.join(synced, 'note.md'), 'from the env test\n');
  const run = start(CLIENT_MAIN, ['--vault', 'envvault'], dir);
  await waitFor('the client to finish its first sync', () => /\[idle\]/.test(run.output()), 10_000);
  const other = await h.device('reader', 'envvault', serverUrl, { user: 'envuser' });
  await waitFor('the note reaches another device', async () => (await other.read('note.md')) === 'from the env test\n');
  run.child.kill('SIGINT');
  await run.exit;

  // Without the option, the vault named in the file is the one it asks for.
  const fromFile = start(CLIENT_MAIN, [], dir);
  await waitFor('the server to refuse the vault from the file', () => /no access to vault/.test(fromFile.output()), 10_000);
  fromFile.child.kill('SIGKILL');
  await fromFile.exit;
});

test('the client shows its usage, with the variables, when a value is missing everywhere', async () => {
  const run = await finished(CLIENT_MAIN, [], await folder(['VAULTSYNC_VAULT=notes']));
  assert.equal(run.code, 1);
  assert.match(run.output, /main\.ts login --url/);
  assert.match(run.output, /VAULTSYNC_URL, VAULTSYNC_USER, VAULTSYNC_VAULT, VAULTSYNC_DIR/);

  const bad = await finished(CLIENT_MAIN, [], await folder(['VAULTSYNC_URL=sync.example.com']));
  assert.equal(bad.code, 1);
  assert.match(bad.output, /VAULTSYNC_URL: "sync\.example\.com" is not an http:\/\/ or https:\/\/ address/);
});

// ---------------------------------------------------------------- the example file and the check command

test('.env.example is exactly what the declarations say, and is ignored by nothing it should not be', async () => {
  const example = await fsp.readFile(nodePath.join(REPO, '.env.example'), 'utf8');
  assert.equal(example, exampleFile(sections), 'regenerate it with: yarn env:check --example > .env.example');

  const declared = sections.flatMap((section) => Object.keys(section.variables)).sort();
  const listed = [...example.matchAll(/^(?:# )?([A-Z][A-Z0-9_]*)=/gm)].map((match) => match[1]).sort();
  assert.deepEqual(listed, declared, 'every declared variable appears exactly once');
  // Only values a new installation must give are left uncommented.
  assert.deepEqual([...example.matchAll(/^([A-Z][A-Z0-9_]*)=(.*)$/gm)].map((m) => [m[1], m[2]]), [['VAULTSYNC_ADMIN_PASSWORD', '']]);

  for (const file of ['.gitignore', '.dockerignore']) {
    const lines = (await fsp.readFile(nodePath.join(REPO, file), 'utf8')).split('\n');
    assert.ok(lines.includes('.env'), `${file} lists .env`);
    assert.ok(!lines.includes('.env.example'));
  }
});

test('the example file, copied and filled in, starts a server with every optional part off', async () => {
  const example = await fsp.readFile(nodePath.join(REPO, '.env.example'), 'utf8');
  const dir = await folder();
  await fsp.writeFile(nodePath.join(dir, '.env'), example.replace('VAULTSYNC_ADMIN_PASSWORD=', 'VAULTSYNC_ADMIN_PASSWORD=filled-in-password'), { mode: 0o600 });
  const free = await freePort();
  const run = await startedServer(dir, { PORT: String(free) });
  const signIn = await api(`http://127.0.0.1:${free}`, 'POST', '/api/auth/login', null, { username: 'admin', password: 'filled-in-password', device: 'd' });
  assert.equal(signIn.status, 200);
  assert.ok(!/: on\b/.test(run.output()), run.output());
  assert.ok(!/not a setting|ignored/.test(run.output()), run.output());
  run.child.kill('SIGTERM');
  await run.exit;
});

test('the check command reports valid and invalid settings and starts nothing', async () => {
  const good = await folder(['PORT=9100', 'VAULTSYNC_ADMIN_PASSWORD=never-print-this-one', 'VAULTSYNC_DATA=./vault-data']);
  const ok = await finished(CHECK, [], good);
  assert.equal(ok.code, 0, ok.output);
  assert.ok(ok.output.includes(`Settings file: ${nodePath.join(good, '.env')}`));
  assert.match(ok.output, /PORT = "9100" {2}\[from \.env\]/);
  assert.match(ok.output, /VAULTSYNC_ADMIN_USER = "admin" {2}\[default\]/);
  assert.match(ok.output, /VAULTSYNC_ADMIN_PASSWORD = \(set, 20 characters\)/);
  assert.match(ok.output, /VAULTSYNC_URL = not set/);
  assert.match(ok.output, /No problems found\./);
  assert.ok(!ok.output.includes('never-print-this-one'));
  assert.deepEqual(await fsp.readdir(good), ['.env'], 'nothing was created');

  const bad = await finished(CHECK, [], await folder(['PORT=80a', 'VAULTSYNC_ADMIN_PASSWORD=never-print-this-one', 'VAULTSYNC_DATAA=x']));
  assert.equal(bad.code, 1);
  assert.match(bad.output, /Problems:\n {2}PORT: "80a" is not a port number/);
  assert.match(bad.output, /Note: VAULTSYNC_DATAA is not a setting/);
  assert.ok(!bad.output.includes('never-print-this-one'));

  const none = await finished(CHECK, [], await folder());
  assert.equal(none.code, 0);
  assert.match(none.output, /Settings file: none found/);

  const example = await finished(CHECK, ['--example'], await folder());
  assert.equal(example.output, exampleFile(sections));
});
