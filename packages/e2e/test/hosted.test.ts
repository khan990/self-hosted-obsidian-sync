// The optional Compose setup for Obsidian in the browser: the command that
// writes the per-user file, the server's switch read from its settings, and the
// files of the setup agreeing with the declared settings. No container is
// started here.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, promises as fsp } from 'node:fs';
import { tmpdir } from 'node:os';
import * as nodePath from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { composeSection } from '@vaultsync/core/settings';

const REPO = nodePath.join(nodePath.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const GENERATOR = nodePath.join(REPO, 'scripts', 'workspaces.mjs');
const SERVER_MAIN = nodePath.join(nodePath.dirname(fileURLToPath(import.meta.resolve('@vaultsync/server'))), 'main.js');

let root: string;

before(async () => {
  root = await fsp.mkdtemp(nodePath.join(tmpdir(), 'vaultsync-hosted-'));
});

after(() => fsp.rm(root, { recursive: true, force: true }));

/** Run a program to its end, with none of the developer's own settings in its environment. */
function run(program: string, args: string[], env: Record<string, string> = {}): Promise<{ code: number | null; output: string }> {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('VAULTSYNC_') && key !== 'PORT'));
  const child = spawn(process.execPath, [program, ...args], { cwd: root, env: { ...clean, ...env } });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  return new Promise((resolve) => child.on('close', (code) => resolve({ code, output })));
}

const generate = (out: string, ...names: string[]) => run(GENERATOR, [...names, '--out', nodePath.join(root, out)]);
const read = (file: string) => fsp.readFile(nodePath.join(root, file), 'utf8');

/** The lines of one top-level service of a generated file. */
function service(text: string, name: string): string[] {
  const lines = text.split('\n');
  const start = lines.indexOf(`  ${name}:`);
  assert.ok(start >= 0, `service ${name}`);
  const length = lines.slice(start + 1).findIndex((line) => line === '');
  return lines.slice(start + 1, start + 1 + length).map((line) => line.trim());
}

// ---------------------------------------------------------------- the generator

test('the generator writes a service, a volume and a network for each user', async () => {
  const res = await generate('two.yaml', 'mira', 'tomas');
  assert.equal(res.code, 0, res.output);
  assert.match(res.output, /workspace-mira, workspace-tomas/);
  assert.match(res.output, /docker compose up -d --remove-orphans/);
  const text = await read('two.yaml');

  for (const user of ['mira', 'tomas']) {
    const lines = service(text, `workspace-${user}`);
    assert.ok(lines.includes('profiles: ["hosted"]'), 'only with the hosted profile');
    assert.ok(lines.includes('image: ${OBSIDIAN_IMAGE:-lscr.io/linuxserver/obsidian:v1.15.1-ls156}'));
    assert.ok(lines.includes('shm_size: 1gb'));
    assert.ok(lines.includes('mem_limit: ${WORKSPACE_MEMORY:-2g}'));
    assert.ok(lines.includes('pids_limit: 512'));
    assert.ok(lines.includes('- no-new-privileges:true'), 'sudo inside the workspace does not work');
    assert.ok(lines.includes('restart: unless-stopped'));
    assert.ok(lines.includes(`- workspace-${user}:/config`), 'its own volume as the home directory');
    // Exactly one network, its own.
    assert.deepEqual(lines.slice(lines.indexOf('networks:') + 1), [`- ws-${user}`]);
  }
  // Each workspace's network is shared with the proxy and the server, and with nobody else.
  for (const shared of ['proxy', 'vaultsync']) {
    assert.deepEqual(service(text, shared), ['networks:', '- default', '- ws-mira', '- ws-tomas']);
  }
  assert.match(text, /\nvolumes:\n {2}workspace-mira:\n {2}workspace-tomas:\n/);
  assert.match(text, /\nnetworks:\n {2}ws-mira:\n {2}ws-tomas:\n/);
  // Nothing that would let a workspace out of its container, and no way in but the proxy.
  assert.ok(!/ports:|privileged|cap_add|devices:|docker\.sock|network_mode|pid:|\.\/|: *\//.test(text.replace(/:\/config/g, '')), text);
});

test('the same list gives the same file, in any order and with repeats', async () => {
  await generate('a.yaml', 'mira', 'tomas');
  await generate('b.yaml', 'tomas', 'mira', 'tomas');
  await generate('a2.yaml', 'mira', 'tomas');
  assert.equal(await read('a.yaml'), await read('a2.yaml'));
  assert.equal(await read('a.yaml'), await read('b.yaml'));
});

test('an invalid name is refused by name, and nothing is written', async () => {
  await generate('kept.yaml', 'mira');
  const before = await read('kept.yaml');
  for (const bad of ['Mira Smith', 'mira/../x', 'a'.repeat(33), 'mira:3000', '']) {
    const res = await generate('kept.yaml', 'tomas', bad);
    assert.equal(res.code, 1, bad);
    assert.ok(res.output.includes(`${JSON.stringify(bad)} is not a VaultSync user name`), res.output);
    assert.match(res.output, /Nothing was written/);
  }
  assert.equal(await read('kept.yaml'), before, 'the earlier file is untouched');
  assert.equal((await generate('never.yaml', 'Mira Smith')).code, 1);
  assert.ok(!existsSync(nodePath.join(root, 'never.yaml')));
});

test('an empty list gives a file with no workspaces', async () => {
  const res = await generate('none.yaml');
  assert.equal(res.code, 0, res.output);
  const text = await read('none.yaml');
  assert.match(text, /^services: \{\}$/m);
  assert.ok(!/workspace-|ws-/.test(text.replace(/^#.*$/gm, '')));
});

// ---------------------------------------------------------------- one description of the settings

test('the Compose files use the defaults that the settings declare', async () => {
  const declared = Object.fromEntries(
    Object.entries(composeSection.variables).flatMap(([name, variable]) => (variable.default === undefined ? [] : [[name, String(variable.default)]])),
  );
  await generate('defaults.yaml', 'mira');
  const files = (await read('defaults.yaml')) + (await fsp.readFile(nodePath.join(REPO, 'compose.yaml'), 'utf8'));
  const used = new Map<string, string>();
  for (const [, name, value] of files.matchAll(/\$\{([A-Z_]+):-([^}]*)\}/g)) {
    if (name in declared) used.set(name, value);
  }
  assert.deepEqual(Object.fromEntries(used), declared);
  // Pinned: a version, never a tag that moves.
  for (const image of [declared.OBSIDIAN_IMAGE, declared.CADDY_IMAGE]) {
    assert.match(image, /:v?\d+\.\d+\.\d+/, image);
    assert.ok(!image.endsWith(':latest'));
  }
});

test('the generated list and local settings stay out of Git, and the proxy configuration never names a user', async () => {
  const ignored = (await fsp.readFile(nodePath.join(REPO, '.gitignore'), 'utf8')).split('\n');
  assert.ok(ignored.includes('compose.workspaces.yaml'));
  assert.ok(ignored.includes('.env'));

  const caddyfile = await fsp.readFile(nodePath.join(REPO, 'deploy', 'Caddyfile'), 'utf8');
  assert.ok(!/workspace-[a-z0-9]/.test(caddyfile.replace(/workspace-error\.html|workspace-mira/g, '')), 'no upstream is written down');
  // The visitor's own header is dropped before the server is asked, and only the server's answer names the upstream.
  const drop = caddyfile.indexOf('request_header -X-Workspace-Upstream');
  const ask = caddyfile.indexOf('forward_auth vaultsync:8787');
  const pass = caddyfile.indexOf('reverse_proxy {http.request.header.X-Workspace-Upstream}:3000');
  assert.ok(drop > 0 && drop < ask && ask < pass, 'drop, then ask, then pass on');
  assert.match(caddyfile, /uri \/api\/workspace\/verify\n\s*copy_headers X-Workspace-Upstream\n/);
  // Found in the trial: outside `route` Caddy runs the first step after the second, and a WebSocket
  // handshake passed on as one never gets an answer from the server.
  const route = caddyfile.indexOf('route {');
  assert.ok(route > 0 && route < drop && caddyfile.indexOf('route {', route + 1) < 0, 'the three steps are in one route block');
  assert.match(caddyfile, /header_up -Connection\n\s*header_up -Upgrade\n/);
});

// ---------------------------------------------------------------- the server's switch

test('the server refuses to start with a workspace origin that is not HTTPS, before it creates anything', async () => {
  const env = { VAULTSYNC_ADMIN_PASSWORD: 'filled-in-password', VAULTSYNC_DATA: './data', PORT: '80a' };
  const res = await run(SERVER_MAIN, [], { ...env, VAULTSYNC_WORKSPACE_ORIGIN: 'http://obsidian.example.com' });
  assert.equal(res.code, 1);
  assert.match(res.output, /VAULTSYNC_WORKSPACE_ORIGIN: "http:\/\/obsidian\.example\.com" is not an https:\/\/ origin/);
  assert.match(res.output, /the workspace origin must use HTTPS/);
  assert.match(res.output, /PORT: "80a" is not a port number/, 'reported together with any other mistake');
  assert.ok(!existsSync(nodePath.join(root, 'data')), 'no data directory was created');
});
