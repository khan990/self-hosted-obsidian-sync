// Development: a running system that follows your edits.
//
//   yarn dev                  the server and the dashboard
//   yarn dev:plugin           the Obsidian plugin
//   yarn dev:client <args>    the headless client, with its usual arguments
//   yarn dev:all              the server, the dashboard and the plugin
//
// It compiles with the same configurations as a release build, using only what
// is already installed: TypeScript's and esbuild's watch modes, and `node --watch`,
// which restarts a program when a file it loaded changes. The shared core is
// always watched, because every part uses its compiled output.
//
// Every line is prefixed with the part it came from. Ctrl+C stops everything.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as nodePath from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = nodePath.join(nodePath.dirname(fileURLToPath(import.meta.url)), '..');
const TSC = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const PARTS = ['server', 'dashboard', 'plugin', 'client'];
const COMPILED = /Found 0 errors\. Watching for file changes/;

// Leading words that name parts are the parts to run; everything after them is for the client.
const args = process.argv.slice(2);
const parts = [];
while (args.length > 0 && PARTS.includes(args[0])) parts.push(args.shift());
if (parts.length === 0) fail(`usage: node scripts/dev.mjs <${PARTS.join('|')}>... [arguments for the client]`);
if (args.length > 0 && !parts.includes('client')) fail(`unknown part "${args[0]}". The parts are: ${PARTS.join(', ')}.`);

function fail(message) {
  console.error(message);
  process.exit(1);
}

function say(part, text) {
  for (const line of text.split('\n')) console.log(`[${part}] ${line}`);
}

// ---------------------------------------------------------------- before anything is watched

// One ordinary build first, so nothing starts against missing or stale output.
function compileOnce(pkg) {
  const result = spawnSync(process.execPath, [TSC, '-p', nodePath.join('packages', pkg, 'tsconfig.json')], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (result.status !== 0) fail(`[${pkg}] does not compile; fix the errors above and start again.`);
}

compileOnce('core');
if (parts.includes('server')) compileOnce('server');

// The settings are read as the server will read them, now that the core is built.
const { ConfigError, loadEnv, readSection } = await import('@vaultsync/core/env');
const { developmentSection, serverSection } = await import('@vaultsync/core/settings');

function settings(section) {
  try {
    return readSection(section, loadEnv({ cwd: ROOT }));
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    console.error('Not started, because of the settings:');
    for (const problem of err.problems) console.error(`  ${problem}`);
    process.exit(1);
  }
}

if (parts.includes('server')) {
  const server = settings(serverSection);
  const database = nodePath.resolve(ROOT, server.VAULTSYNC_DATA, 'vaultsync.db');
  if (!server.VAULTSYNC_ADMIN_PASSWORD && !existsSync(database)) {
    fail(
      'The server has no users yet and needs an administrator password for its first start.\n' +
        (existsSync(nodePath.join(ROOT, '.env'))
          ? 'Set VAULTSYNC_ADMIN_PASSWORD in .env (at least 12 characters), then run this again.'
          : 'Copy .env.example to .env, set VAULTSYNC_ADMIN_PASSWORD (at least 12 characters), then run this again.'),
    );
  }
}

/** The plugin's folder in the development vault, or null when none is configured. */
function pluginFolder() {
  const development = settings(developmentSection);
  if (!development) return null;
  const vault = nodePath.resolve(ROOT, development.VAULTSYNC_DEV_VAULT);
  const isFolder = (path) => existsSync(path) && statSync(path).isDirectory();
  if (!isFolder(vault)) fail(`VAULTSYNC_DEV_VAULT: ${vault} is not a folder. Nothing was written.`);
  if (!isFolder(nodePath.join(vault, '.obsidian'))) {
    fail(
      `VAULTSYNC_DEV_VAULT: ${vault} is not an Obsidian vault (it has no .obsidian folder). ` +
        'Open the folder as a vault in Obsidian once, then run this again. Nothing was written.',
    );
  }
  return nodePath.join(vault, '.obsidian', 'plugins', 'vaultsync');
}

const installInto = parts.includes('plugin') ? pluginFolder() : null;

// ---------------------------------------------------------------- the processes

const children = new Map();
let stopping = false;

/**
 * Start one long-running process and show what it prints.
 * `onLine` sees each line, for the few places that wait for a compiler.
 */
function run(part, name, argv, options = {}) {
  const child = spawn(process.execPath, argv, {
    cwd: options.cwd ?? ROOT,
    stdio: [options.stdin ?? 'ignore', 'pipe', 'pipe'],
  });
  children.set(name, child);
  for (const stream of [child.stdout, child.stderr]) {
    let pending = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      const lines = (pending + chunk).split('\n');
      pending = lines.pop();
      for (const line of lines) {
        // Watch modes clear the screen; that would wipe the other parts' output.
        const clean = line.replace(/\x1bc|\x1b\[[0-9;]*[A-Za-z]/g, '').trimEnd();
        if (clean) say(part, clean);
        options.onLine?.(clean);
      }
    });
    stream.on('end', () => {
      if (pending.trim()) say(part, pending.trimEnd());
    });
  }
  child.on('exit', (code, signal) => {
    children.delete(name);
    if (stopping) return;
    // A process that ends by itself ends the session, with its status.
    say(part, `${name} stopped${signal ? ` (${signal})` : ` with status ${code}`}`);
    stop(code ?? 1);
  });
  return child;
}

function stop(status) {
  if (stopping) return;
  stopping = true;
  for (const child of children.values()) child.kill('SIGTERM');
  // Anything that ignores the request is not waited for indefinitely.
  const force = setTimeout(() => {
    for (const child of children.values()) child.kill('SIGKILL');
  }, 5000);
  const wait = setInterval(() => {
    if (children.size > 0) return;
    clearInterval(wait);
    clearTimeout(force);
    process.exit(status);
  }, 50);
}

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop(0));

function watchCompile(pkg, onCompiled) {
  run(pkg, `${pkg} compiler`, [TSC, '-p', nodePath.join('packages', pkg, 'tsconfig.json'), '--watch', '--preserveWatchOutput'], {
    onLine: (line) => {
      if (COMPILED.test(line)) onCompiled?.();
    },
  });
}

watchCompile('core');

if (parts.includes('server')) {
  // The server is started once its first watched compile is through. From then on
  // `node --watch` restarts it whenever a compiled file it loaded changes, which
  // includes the core's. A crash leaves `node --watch` waiting for the next change.
  let started = false;
  watchCompile('server', () => {
    if (started) return;
    started = true;
    run('server', 'server', ['--watch', '--watch-preserve-output', nodePath.join('packages', 'server', 'dist', 'main.js')]);
  });
}

if (parts.includes('dashboard')) {
  run('dashboard', 'dashboard build', ['esbuild.config.mjs', '--watch'], { cwd: nodePath.join(ROOT, 'packages', 'dashboard') });
}

if (parts.includes('plugin')) {
  if (!installInto) say('plugin', 'no development vault is set (VAULTSYNC_DEV_VAULT), so builds stay in packages/plugin/dist');
  run('plugin', 'plugin build', ['esbuild.config.mjs', '--watch', ...(installInto ? [`--install-into=${installInto}`] : [])], {
    cwd: nodePath.join(ROOT, 'packages', 'plugin'),
  });
}

if (parts.includes('client')) {
  run('client', 'client', ['--watch', '--watch-preserve-output', nodePath.join('packages', 'headless-client', 'src', 'main.ts'), ...args], {
    // The client may ask for a password.
    stdin: 'inherit',
  });
}
