// Hosted Obsidian ("workspaces"): the browser session on the workspace origin
// and the check the reverse proxy makes, against a real server. The requests
// here are the ones the proxy and a browser would send; no proxy runs.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as http from 'node:http';
import * as nodePath from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { createSyncServer } from '@vaultsync/server';
import { ADMIN, PASSWORD, api, createHarness, waitFor } from './helpers.ts';
import type { Harness } from './helpers.ts';

const ORIGIN = 'https://obsidian.example.com';
const EVIL = 'https://evil.example';

let h: Harness;
/** A server with the feature on. */
let url: string;
/** A server as it is by default. */
let plain: string;
let dataDir: string;

before(async () => {
  h = await createHarness();
  ({ url } = await h.startServer('hosted', { workspaceOrigin: ORIGIN }));
  ({ url: plain } = await h.startServer('plain'));
  dataDir = nodePath.join(h.root, 'hosted');
});

after(() => h.cleanup());

interface Answer {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

/** One request with exactly these headers: `fetch` adds some of its own (Sec-Fetch-Mode among them). */
function request(base: string, method: string, path: string, headers: Record<string, string> = {}, body?: unknown): Promise<Answer> {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request(
      base + path,
      { method, headers: { ...headers, ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}) } },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text }));
      },
    );
    req.on('error', reject);
    req.end(payload);
  });
}

const signIn = (username: string, password: string, headers: Record<string, string> = { Origin: ORIGIN }) =>
  request(url, 'POST', '/_vaultsync/session', headers, { username, password });

/** Create the user and sign in to the workspace origin; returns the Cookie header a browser would then send. */
async function session(user: string): Promise<string> {
  if (user !== ADMIN.user) await h.signIn(url, user, 'setup');
  const res = await signIn(user, user === ADMIN.user ? ADMIN.password : PASSWORD);
  assert.equal(res.status, 204, `workspace sign-in of ${user}`);
  return res.headers['set-cookie']![0].split(';')[0];
}

/** What the proxy asks for a request of the visitor's browser. */
const verify = (headers: Record<string, string>, method = 'GET', uri = '/') =>
  request(url, 'GET', '/api/workspace/verify', { 'X-Forwarded-Method': method, 'X-Forwarded-Uri': uri, ...headers });

const NAVIGATION = { 'Sec-Fetch-Mode': 'navigate', Accept: 'text/html' };

function db(): DatabaseSync {
  return new DatabaseSync(nodePath.join(dataDir, 'vaultsync.db'));
}

// ---------------------------------------------------------------- the switch

test('without a workspace origin none of the workspace paths exist', async () => {
  assert.equal((await request(plain, 'GET', '/_vaultsync/login')).status, 404);
  assert.equal((await request(plain, 'GET', '/api/workspace/verify')).status, 404);
  assert.equal((await request(plain, 'POST', '/_vaultsync/session', {}, { username: ADMIN.user, password: ADMIN.password })).status, 404);
  assert.equal((await request(plain, 'POST', '/_vaultsync/session/logout')).status, 404);
  // And the rest is as before.
  assert.equal((await request(plain, 'GET', '/health')).status, 200);
});

test('a workspace origin must be https, or localhost', async () => {
  const start = (workspaceOrigin: string, name: string) =>
    createSyncServer({ dataDir: nodePath.join(h.root, name), admin: ADMIN, workspaceOrigin });
  await assert.rejects(start('http://obsidian.example.com', 'insecure'), /must use HTTPS/);
  await assert.rejects(start('https://obsidian.example.com/', 'slash'), /must use HTTPS/);
  await assert.rejects(start('obsidian.example.com', 'bare'), /must use HTTPS/);
  for (const [origin, name] of [['http://localhost:8080', 'local'], ['https://obsidian.example.com:8443', 'port']]) {
    await (await start(origin, name)).close();
  }
});

// ---------------------------------------------------------------- the sign-in page

test('the sign-in page is served, and can load nothing from anywhere else', async () => {
  const page = await request(url, 'GET', '/_vaultsync/login');
  assert.equal(page.status, 200);
  assert.match(String(page.headers['content-type']), /^text\/html/);
  assert.match(page.body, /name="username"/);
  assert.match(page.body, /type="password"/);

  const csp = String(page.headers['content-security-policy']);
  assert.match(csp, /default-src 'none'/);
  assert.ok(!/https?:|\*|unsafe/.test(csp), csp);
  // The only style and the only script are the page's own, admitted by their hashes.
  const hash = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
  const style = /<style>([\s\S]*?)<\/style>/.exec(page.body)![1];
  const script = /<script>([\s\S]*?)<\/script>/.exec(page.body)![1];
  assert.ok(csp.includes(`style-src ${hash(style)};`), 'the style matches its hash');
  assert.ok(csp.includes(`script-src ${hash(script)};`), 'the script matches its hash');
  assert.ok(!/(src|href)=|url\(|https?:\/\//.test(page.body), 'no reference to another resource');
});

// ---------------------------------------------------------------- the session

test('the right password sets a cookie that scripts and other sites cannot use', async () => {
  await h.signIn(url, 'mira', 'setup');
  const before = Date.now();
  const res = await signIn('mira', PASSWORD);
  assert.equal(res.status, 204);
  assert.equal(res.headers['set-cookie']!.length, 1);
  const [pair, ...attributes] = res.headers['set-cookie']![0].split('; ');
  assert.match(pair, /^vaultsync_workspace=[\w-]{40,}$/);
  // No Domain: the cookie belongs to the workspace host alone.
  assert.deepEqual(attributes.sort(), ['HttpOnly', 'Max-Age=604800', 'Path=/', 'SameSite=Strict', 'Secure']);

  const rows = db().prepare("SELECT kind, expires_at, token_hash FROM devices WHERE user = 'mira' AND kind = 'workspace'").all();
  assert.equal(rows.length, 1);
  const days = (Number(rows[0].expires_at) - before) / 86_400_000;
  assert.ok(days > 6.99 && days < 7.01, `expires in ${days} days`);
  assert.notEqual(rows[0].token_hash, pair.split('=')[1], 'only a hash of the token is stored');

  // Not a device: the dashboard lists the device she signed in with, and nothing for the session.
  const user = await api(url, 'GET', '/api/admin/users/mira', await h.adminToken(url));
  assert.deepEqual(user.body.devices.map((d: { name: string }) => d.name), ['setup']);
  const clients = await api(url, 'GET', '/api/admin/clients', await h.adminToken(url));
  assert.ok(!JSON.stringify(clients.body).includes('"workspace"'), 'not among the clients');
});

test('a wrong password sets no cookie and counts towards the throttle that device sign-in uses', async () => {
  await h.signIn(url, 'guessed', 'setup');
  const wrong = await signIn('guessed', 'not-the-password');
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers['set-cookie'], undefined);
  assert.equal((await signIn('nobody-here', PASSWORD)).status, 401);
  assert.equal((await signIn('', '')).status, 400);

  for (let i = 0; i < 9; i++) assert.equal((await signIn('guessed', `wrong-${i}`)).status, 401);
  // Ten failures: blocked here and for a device, even with the right password.
  assert.equal((await signIn('guessed', PASSWORD)).status, 429);
  const device = await api(url, 'POST', '/api/auth/login', null, { username: 'guessed', password: PASSWORD, device: 'laptop' });
  assert.equal(device.status, 429);
});

// ---------------------------------------------------------------- the proxy's check

test('a valid session is answered with the name of that user\'s workspace', async () => {
  const mira = await session('mira');
  const tomas = await session('tomas');
  const kinds: Record<string, string>[] = [NAVIGATION, { 'Sec-Fetch-Mode': 'cors' }, { Origin: ORIGIN, Upgrade: 'websocket' }];
  for (const headers of kinds) {
    const res = await verify({ Cookie: mira, ...headers });
    assert.equal(res.status, 200);
    assert.equal(res.headers['x-workspace-upstream'], 'workspace-mira');
  }
  assert.equal((await verify({ Cookie: tomas })).headers['x-workspace-upstream'], 'workspace-tomas');
  // Beside other cookies, as a browser sends them.
  assert.equal((await verify({ Cookie: `theme=dark; ${mira}; other=1` })).status, 200);
  // What the visitor claims is not what is answered.
  const forged = await verify({ Cookie: mira, 'X-Workspace-Upstream': 'workspace-tomas' });
  assert.equal(forged.headers['x-workspace-upstream'], 'workspace-mira');
});

test('without a session a page load is sent to sign-in, and anything else gets 401', async () => {
  const page = await verify(NAVIGATION);
  assert.equal(page.status, 302);
  assert.equal(page.headers.location, `${ORIGIN}/_vaultsync/login`);
  assert.equal(page.headers['x-workspace-upstream'], undefined);
  // A browser that does not send Sec-Fetch-Mode, asking for a page.
  assert.equal((await verify({ Accept: 'text/html,application/xhtml+xml' })).status, 302);

  const refused: [Record<string, string>, string][] = [
    [{ 'Sec-Fetch-Mode': 'cors' }, 'GET'],
    [{ 'Sec-Fetch-Mode': 'no-cors', Accept: 'image/png' }, 'GET'],
    [{ 'Sec-Fetch-Mode': 'websocket', Upgrade: 'websocket', Origin: ORIGIN }, 'GET'],
    [{ 'Sec-Fetch-Mode': 'navigate' }, 'POST'],
    [{}, 'GET'],
  ];
  for (const [headers, method] of refused) {
    const res = await verify(headers, method);
    assert.equal(res.status, 401, JSON.stringify(headers));
    assert.equal(res.headers.location, undefined);
  }
  assert.equal((await verify({ Cookie: 'vaultsync_workspace=made-up', 'Sec-Fetch-Mode': 'cors' })).status, 401);
});

test('a request started by another site is refused, even with a valid session', async () => {
  const mira = await session('mira');
  // The proxy asks with a plain request: it must not pass the handshake's `Connection: Upgrade` on.
  const handshake = await verify({ Cookie: mira, Origin: EVIL, Upgrade: 'websocket', 'Sec-Fetch-Mode': 'websocket' });
  assert.equal(handshake.status, 401);
  assert.equal(handshake.headers['x-workspace-upstream'], undefined);
  assert.equal((await verify({ Cookie: mira, Origin: 'http://obsidian.example.com' })).status, 401);
  assert.equal((await verify({ Cookie: mira, Origin: ORIGIN })).status, 200);
});

test('a session ends after seven days, and when its user is disabled', async () => {
  const old = await session('lapsed');
  assert.equal((await verify({ Cookie: old })).status, 200);
  // As if eight days had gone by.
  const store = db();
  store.prepare("UPDATE devices SET expires_at = expires_at - ? WHERE user = 'lapsed' AND kind = 'workspace'").run(8 * 86_400_000);
  store.close();
  assert.equal((await verify({ Cookie: old, ...NAVIGATION })).status, 302);

  const fired = await session('fired');
  assert.equal((await verify({ Cookie: fired })).status, 200);
  const admin = await h.adminToken(url);
  assert.equal((await api(url, 'PATCH', '/api/admin/users/fired', admin, { disabled: true })).status, 200);
  assert.equal((await verify({ Cookie: fired, ...NAVIGATION })).status, 302);
  assert.equal((await signIn('fired', PASSWORD)).status, 401);
  // Enabling the account again does not bring the old session back.
  assert.equal((await api(url, 'PATCH', '/api/admin/users/fired', admin, { disabled: false })).status, 200);
  assert.equal((await verify({ Cookie: fired, ...NAVIGATION })).status, 302);
});

// ---------------------------------------------------------------- sign-out

test('sign-out revokes the session; another site can neither sign out nor sign in', async () => {
  const mira = await session('mira');
  const crossSite = await request(url, 'POST', '/_vaultsync/session/logout', { Cookie: mira, Origin: EVIL });
  assert.equal(crossSite.status, 403);
  assert.equal(crossSite.headers['set-cookie'], undefined);
  assert.equal((await verify({ Cookie: mira })).status, 200, 'the session is still valid');
  assert.equal((await signIn('mira', PASSWORD, { Origin: EVIL })).status, 403);

  const out = await request(url, 'POST', '/_vaultsync/session/logout', { Cookie: mira, Origin: ORIGIN });
  assert.equal(out.status, 204);
  assert.match(out.headers['set-cookie']![0], /^vaultsync_workspace=; Max-Age=0; /);
  assert.equal((await verify({ Cookie: mira, ...NAVIGATION })).status, 302, 'the old cookie is no longer accepted');
  // Signing out again, or with no session at all, is fine.
  assert.equal((await request(url, 'POST', '/_vaultsync/session/logout', { Cookie: mira, Origin: ORIGIN })).status, 204);
  assert.equal((await request(url, 'POST', '/_vaultsync/session/logout', { Origin: ORIGIN })).status, 204);
});

// ---------------------------------------------------------------- what the cookie is not

test('the session opens a workspace and nothing else', async () => {
  const cookie = await session(ADMIN.user);
  const token = cookie.split('=')[1];
  await h.grant(url, 'notes', ADMIN.user);
  const blob = `/v/notes/blob/${'0'.repeat(64)}`;

  // As a cookie, on everything that takes a bearer token.
  for (const path of ['/api/admin/users', '/api/me', '/api/vaults', blob]) {
    assert.equal((await request(url, 'GET', path, { Cookie: cookie })).status, 401, path);
  }
  // Copied out of the browser and presented as a bearer token, it is still not one.
  for (const path of ['/api/admin/users', '/api/me', blob]) {
    assert.equal((await api(url, 'GET', path, token)).status, 401, path);
  }
  const ws = new WebSocket(url.replace(/^http/, 'ws') + '/ws', { headers: { Cookie: cookie } } as never);
  const messages: { t: string; message?: string }[] = [];
  ws.onmessage = (event) => messages.push(JSON.parse(String(event.data)));
  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('could not connect'));
  });
  ws.send(JSON.stringify({ t: 'hello', token, vault: 'notes', device: 'raw', epoch: null, since: 0 }));
  await waitFor('an answer to hello', () => messages.length > 0);
  assert.deepEqual(messages[0], { t: 'error', message: 'invalid token' });
  ws.close();

  // And the other way round: a device's or the dashboard's token is not a workspace session.
  const device = await h.signIn(url, 'mira', 'laptop');
  for (const bearer of [device, await h.adminToken(url)]) {
    assert.equal((await verify({ Cookie: `vaultsync_workspace=${bearer}` })).status, 401);
  }
});
