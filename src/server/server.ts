import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream, promises as fsp } from 'node:fs';
import * as http from 'node:http';
import * as nodePath from 'node:path';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { HASH_RE, INLINE_MAX_BYTES, VAULT_RE, validPath } from '../core/protocol.ts';
import type { ClientMsg, ServerMsg } from '../core/protocol.ts';
import { Store } from './store.ts';

export interface ServerOptions {
  dataDir: string;
  token: string;
  maxBlobBytes?: number;
  /** Versions newer than this are all kept. Default: one hour. */
  keepAllMs?: number;
  /** Older versions are kept only if they stayed current at least this long. Default: five minutes. */
  stableMs?: number;
  log?: (message: string) => void;
}

interface Client {
  ws: WebSocket;
  vault: string | null;
  device: string;
  alive: boolean;
}

export interface SyncServer {
  http: http.Server;
  /** Remove short-lived intermediate versions and the contents only they used. Runs hourly by itself. */
  compact(): Promise<{ versions: number; blobs: number }>;
  close(): Promise<void>;
}

export async function createSyncServer(opts: ServerOptions): Promise<SyncServer> {
  if (!opts.token) throw new Error('a non-empty token is required');
  const log = opts.log ?? (() => {});
  const maxBlobBytes = opts.maxBlobBytes ?? 200 * 1024 * 1024;
  await fsp.mkdir(nodePath.join(opts.dataDir, 'blobs'), { recursive: true });
  const store = new Store(nodePath.join(opts.dataDir, 'vaultsync.db'));
  const rooms = new Map<string, Set<Client>>();
  const expected = createHash('sha256').update(opts.token).digest();

  const tokenOk = (token: unknown): boolean =>
    typeof token === 'string' && timingSafeEqual(createHash('sha256').update(token).digest(), expected);

  const blobPath = (vault: string, hash: string): string =>
    nodePath.join(opts.dataDir, 'blobs', vault, hash.slice(0, 2), hash);

  const blobExists = (vault: string, hash: string): Promise<boolean> =>
    fsp.stat(blobPath(vault, hash)).then(
      (st) => st.isFile(),
      () => false,
    );

  const writeBlob = async (vault: string, hash: string, body: Buffer): Promise<void> => {
    const file = blobPath(vault, hash);
    await fsp.mkdir(nodePath.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
    await fsp.writeFile(tmp, body, { flush: true });
    await fsp.rename(tmp, file);
  };

  // ------------------------------------------------------------------ HTTP: blobs

  const server = http.createServer((req, res) => {
    handleHttp(req, res).catch((err) => {
      log(`http error: ${err instanceof Error ? err.message : err}`);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });

  async function handleHttp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, PUT, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
      return;
    }
    const match = /^\/v\/([^/]+)\/blob\/([^/]+)$/.exec(url.pathname);
    if (!match || !VAULT_RE.test(match[1]) || !HASH_RE.test(match[2])) {
      res.writeHead(404).end();
      return;
    }
    const auth = req.headers.authorization ?? '';
    if (!auth.startsWith('Bearer ') || !tokenOk(auth.slice(7))) {
      res.writeHead(401).end();
      return;
    }
    const [, vault, hash] = match;
    const file = blobPath(vault, hash);

    if (req.method === 'HEAD' || req.method === 'GET') {
      const st = await fsp.stat(file).catch(() => null);
      if (!st?.isFile()) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': st.size });
      if (req.method === 'HEAD') res.end();
      else createReadStream(file).pipe(res);
      return;
    }

    if (req.method === 'PUT') {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > maxBlobBytes) {
          res.writeHead(413).end();
          req.destroy();
          return;
        }
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks);
      if (createHash('sha256').update(body).digest('hex') !== hash) {
        res.writeHead(400, { 'Content-Type': 'text/plain' }).end('content does not match hash');
        return;
      }
      await writeBlob(vault, hash, body);
      res.writeHead(201).end();
      return;
    }

    res.writeHead(405).end();
  }

  // ------------------------------------------------------------------ WebSocket: changes

  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url ?? '/', 'http://localhost').pathname !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws));
  });

  const send = (ws: WebSocket, msg: ServerMsg): void => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  };

  function onConnection(ws: WebSocket): void {
    const client: Client = { ws, vault: null, device: '', alive: true };
    const helloTimer = setTimeout(() => {
      if (!client.vault) ws.close();
    }, 10_000);

    ws.on('pong', () => (client.alive = true));
    ws.on('close', () => {
      clearTimeout(helloTimer);
      if (client.vault) rooms.get(client.vault)?.delete(client);
    });
    ws.on('error', () => ws.terminate());
    ws.on('message', (raw) => {
      client.alive = true;
      let msg: ClientMsg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      handleMessage(client, msg).catch((err) => {
        log(`ws error: ${err instanceof Error ? err.message : err}`);
        ws.close();
      });
    });
  }

  async function handleMessage(client: Client, msg: ClientMsg): Promise<void> {
    const { ws } = client;
    if (msg.t === 'ping') {
      send(ws, { t: 'pong' });
      return;
    }

    if (msg.t === 'hello') {
      if (client.vault) return;
      if (!tokenOk(msg.token)) {
        send(ws, { t: 'error', message: 'invalid token' });
        ws.close();
        return;
      }
      if (typeof msg.vault !== 'string' || !VAULT_RE.test(msg.vault)) {
        send(ws, { t: 'error', message: 'invalid vault name (use letters, digits, - and _)' });
        ws.close();
        return;
      }
      const vault = store.openVault(msg.vault);
      const known = msg.epoch === vault.epoch && Number.isSafeInteger(msg.since) && msg.since <= vault.seq;
      client.vault = msg.vault;
      client.device = String(msg.device ?? 'unknown').slice(0, 64);
      let room = rooms.get(msg.vault);
      if (!room) rooms.set(msg.vault, (room = new Set()));
      room.add(client);
      send(ws, {
        t: 'welcome',
        epoch: vault.epoch,
        seq: vault.seq,
        changes: store.headsSince(msg.vault, known ? msg.since : 0),
      });
      log(`${client.device} joined ${msg.vault}`);
      return;
    }

    if (!client.vault) {
      ws.close();
      return;
    }

    if (msg.t === 'push') {
      const hashOk = (h: unknown): boolean => h === null || (typeof h === 'string' && HASH_RE.test(h));
      if (
        !Number.isSafeInteger(msg.id) ||
        !validPath(msg.path) ||
        !hashOk(msg.hash) ||
        !hashOk(msg.parent) ||
        !Number.isFinite(msg.size) ||
        !Number.isFinite(msg.mtime)
      ) {
        send(ws, { t: 'reject', id: Number(msg.id) || 0, reason: 'bad-request' });
        return;
      }
      let inline: string | undefined;
      if (msg.hash && typeof msg.data === 'string') {
        // Small file sent inside the message: verify it and store it as a blob,
        // so devices that catch up later can still download it.
        const body = Buffer.from(msg.data, 'base64');
        if (body.length > INLINE_MAX_BYTES || createHash('sha256').update(body).digest('hex') !== msg.hash) {
          send(ws, { t: 'reject', id: msg.id, reason: 'bad-request' });
          return;
        }
        if (!(await blobExists(client.vault, msg.hash))) await writeBlob(client.vault, msg.hash, body);
        inline = msg.data;
      } else if (msg.hash && !(await blobExists(client.vault, msg.hash))) {
        send(ws, { t: 'reject', id: msg.id, reason: 'missing-blob' });
        return;
      }
      const result = store.push(client.vault, client.device, {
        path: msg.path,
        parent: msg.parent,
        hash: msg.hash,
        size: Math.floor(msg.size),
        mtime: Math.floor(msg.mtime),
      });
      if (!result.ok) {
        send(ws, { t: 'reject', id: msg.id, reason: 'conflict', head: result.head });
        return;
      }
      if (result.change) {
        // Everyone, including the sender, sees changes in sequence order.
        const text = JSON.stringify({ t: 'change', change: result.change } satisfies ServerMsg);
        const withData =
          inline === undefined
            ? text
            : JSON.stringify({ t: 'change', change: { ...result.change, data: inline } } satisfies ServerMsg);
        for (const peer of rooms.get(client.vault) ?? []) {
          // The sender already has the content.
          if (peer.ws.readyState === peer.ws.OPEN) peer.ws.send(peer === client ? text : withData);
        }
      }
      send(ws, { t: 'ack', id: msg.id, seq: result.seq });
    }
  }

  // ------------------------------------------------------------------ compaction

  // Live typing produces a version every fraction of a second. Once they are
  // old, only versions that lasted a while are worth keeping.
  const keepAllMs = opts.keepAllMs ?? 60 * 60 * 1000;
  const stableMs = opts.stableMs ?? 5 * 60 * 1000;

  async function compact(): Promise<{ versions: number; blobs: number }> {
    const cutoff = Date.now() - keepAllMs;
    const versions = store.thinHistory(cutoff, stableMs);
    let blobs = 0;
    for (const vault of store.vaultNames()) {
      const dir = nodePath.join(opts.dataDir, 'blobs', vault);
      const entries = await fsp.readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
      // Read the references after listing, so a blob pushed meanwhile is seen as referenced.
      const referenced = store.referencedHashes(vault);
      for (const entry of entries) {
        if (!entry.isFile() || !HASH_RE.test(entry.name) || referenced.has(entry.name)) continue;
        const file = nodePath.join(entry.parentPath, entry.name);
        const st = await fsp.stat(file).catch(() => null);
        // A recent unreferenced blob may be an upload whose push has not arrived yet.
        if (!st || st.mtimeMs > cutoff) continue;
        await fsp.rm(file, { force: true });
        blobs++;
      }
    }
    if (versions || blobs) log(`compaction removed ${versions} old versions and ${blobs} unused contents`);
    return { versions, blobs };
  }

  const compactor = setInterval(() => {
    compact().catch((err) => log(`compaction failed: ${err instanceof Error ? err.message : err}`));
  }, 60 * 60 * 1000);
  compactor.unref();

  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const client of room) {
        if (!client.alive) client.ws.terminate();
        else {
          client.alive = false;
          client.ws.ping();
        }
      }
    }
  }, 30_000);

  return {
    http: server,
    compact,
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(heartbeat);
        clearInterval(compactor);
        for (const ws of wss.clients) ws.terminate();
        wss.close();
        server.close(() => {
          store.close();
          resolve();
        });
        server.closeAllConnections();
      }),
  };
}
