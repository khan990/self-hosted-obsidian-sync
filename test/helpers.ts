// Shared by the end-to-end tests: a real server on a free port, and simulated
// devices that sign in and sync a temporary folder with it.

import assert from 'node:assert/strict';
import { promises as fsp } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import * as nodePath from 'node:path';
import { SyncEngine } from '../src/core/engine.ts';
import type { Status } from '../src/core/engine.ts';
import { JsonStateStore, NodeFS } from '../src/core/nodefs.ts';
import type { Role } from '../src/core/protocol.ts';
// The server is compiled first (see "pretest"): Nest's decorators cannot run from source.
import { createSyncServer } from '../dist/server/server.js';
import type { ServerOptions, SyncServer } from '../dist/server/server.js';

export const ADMIN = { user: 'admin', password: 'admin-password-0123' };
/** Every test user gets this password. */
export const PASSWORD = 'test-password-0123';

export interface Running {
  server: SyncServer;
  url: string;
}

export interface Device {
  dir: string;
  engine: SyncEngine;
  /** Every status the engine reported, in order. */
  statuses: Status[];
  roles: Role[];
  progress: [number, number][];
  logs: string[];
  start(serverUrl?: string): Promise<SyncEngine>;
  write(path: string, content: string | Uint8Array): Promise<void>;
  read(path: string): Promise<string | null>;
  remove(path: string): Promise<void>;
  files(): Promise<string[]>;
}

export interface Reply {
  status: number;
  // The tests read whatever the endpoint returns.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

/** One HTTP call to the API. `body` is sent as JSON. */
export async function api(url: string, method: string, path: string, token?: string | null, body?: unknown): Promise<Reply> {
  const res = await fetch(url + path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // not JSON
  }
  return { status: res.status, body: parsed };
}

export async function waitFor(what: string, cond: () => Promise<boolean> | boolean, ms = 5000): Promise<void> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await cond()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail(`timed out waiting for: ${what}`);
}

export interface Harness {
  root: string;
  engines: SyncEngine[];
  startServer(name: string, options?: Partial<ServerOptions>): Promise<Running>;
  /** A dashboard-style token for the bootstrap administrator. */
  adminToken(url: string): Promise<string>;
  /** Create the user if needed (with PASSWORD) and sign in from the named device. */
  signIn(url: string, user: string, device: string): Promise<string>;
  /** Make `user` a member of the vault, creating the vault (owned by the administrator) if needed. */
  grant(url: string, vault: string, user: string, role?: Role): Promise<void>;
  /**
   * A device of `user` (default "tester") syncing `vault` in its own folder.
   * The user is created and made an editor of the vault as needed.
   */
  device(name: string, vault: string, url: string, options?: { user?: string; role?: Role; autostart?: boolean }): Promise<Device>;
  cleanup(): Promise<void>;
}

export async function createHarness(): Promise<Harness> {
  const root = await fsp.mkdtemp(nodePath.join(tmpdir(), 'vaultsync-test-'));
  const engines: SyncEngine[] = [];
  const servers: SyncServer[] = [];
  const adminTokens = new Map<string, string>();

  const h: Harness = {
    root,
    engines,

    async startServer(name, options = {}) {
      const server = await createSyncServer({ dataDir: nodePath.join(root, name), admin: ADMIN, ...options });
      await new Promise<void>((resolve) => server.http.listen(0, '127.0.0.1', resolve));
      // A test may close its own server; cleanup then has nothing left to do for it.
      const close = server.close;
      let closed: Promise<void> | null = null;
      server.close = () => (closed ??= close());
      servers.push(server);
      return { server, url: `http://127.0.0.1:${(server.http.address() as AddressInfo).port}` };
    },

    async adminToken(url) {
      let token = adminTokens.get(url);
      if (!token) {
        const res = await api(url, 'POST', '/api/auth/login', null, {
          username: ADMIN.user,
          password: ADMIN.password,
          device: 'test-runner',
          kind: 'web',
        });
        assert.equal(res.status, 200, 'administrator sign-in');
        token = res.body.token as string;
        adminTokens.set(url, token);
      }
      return token;
    },

    async signIn(url, user, device) {
      if (user !== ADMIN.user) {
        const created = await api(url, 'POST', '/api/admin/users', await h.adminToken(url), { name: user, password: PASSWORD });
        assert.ok(created.status === 201 || created.status === 409, `create user ${user}: ${created.status}`);
      }
      const res = await api(url, 'POST', '/api/auth/login', null, {
        username: user,
        password: user === ADMIN.user ? ADMIN.password : PASSWORD,
        device,
        platform: 'test',
      });
      assert.equal(res.status, 200, `sign-in of ${user}`);
      return res.body.token as string;
    },

    async grant(url, vault, user, role = 'editor') {
      const admin = await h.adminToken(url);
      const created = await api(url, 'POST', '/api/vaults', admin, { name: vault });
      assert.ok(created.status === 201 || created.status === 409, `create vault ${vault}: ${created.status}`);
      if (user === ADMIN.user) return;
      const made = await api(url, 'POST', '/api/admin/users', admin, { name: user, password: PASSWORD });
      assert.ok(made.status === 201 || made.status === 409, `create user ${user}: ${made.status}`);
      const res = await api(url, 'PUT', `/api/admin/vaults/${vault}/members/${user}`, admin, { role });
      assert.equal(res.status, 204, `grant ${user} ${role} on ${vault}`);
    },

    async device(name, vault, url, options = {}) {
      const user = options.user ?? 'tester';
      const dir = nodePath.join(root, `${vault}-${name}`);
      await fsp.mkdir(dir, { recursive: true });
      const fs = new NodeFS(dir);
      // The device name is unique per vault, so signing one device in never replaces another's token.
      const deviceName = `${vault}-${name}`;
      const tokens = new Map<string, string>();
      const dev: Device = {
        dir,
        engine: undefined as unknown as SyncEngine,
        statuses: [],
        roles: [],
        progress: [],
        logs: [],
        async start(serverUrl = url) {
          let token = tokens.get(serverUrl);
          if (!token) {
            token = await h.signIn(serverUrl, user, deviceName);
            await h.grant(serverUrl, vault, user, options.role);
            tokens.set(serverUrl, token);
          }
          dev.engine = new SyncEngine({
            url: serverUrl,
            token,
            vault,
            device: deviceName,
            fs,
            store: new JsonStateStore(nodePath.join(dir, '.vaultsync', 'state.json')),
            pushDelayMs: 10,
            confirmMassDelete: async () => false,
            onStatus: (status) => dev.statuses.push(status),
            onRole: (role) => dev.roles.push(role),
            onProgress: (done, total) => dev.progress.push([done, total]),
            log: (message) => dev.logs.push(message),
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
      if (options.autostart !== false) await dev.start();
      return dev;
    },

    async cleanup() {
      try {
        await Promise.all(engines.map((e) => e.stop()));
      } finally {
        await Promise.all(servers.map((s) => s.close().catch(() => {})));
        await fsp.rm(root, { recursive: true, force: true });
      }
    },
  };
  return h;
}
