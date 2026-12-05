// A client for working on a vault that is not stored on this device: the web
// editor's view of a vault. It keeps the list of files the server reports,
// fetches a file's content when asked, and pushes exactly what the caller
// explicitly did, each time naming the version the caller saw.
//
// Unlike SyncEngine it has no folder to compare with, so it never scans, never
// infers a deletion and keeps nothing between runs. Runs in browsers and Node.

import { conflictPath, defaultIgnore } from './engine.ts';
import type { Timers } from './engine.ts';
import { sha256 } from './hash.ts';
import { decodeText, isTextPath, mergeText } from './merge.ts';
import { INLINE_MAX_BYTES, fromBase64, toBase64, validPath } from './protocol.ts';
import type { ClientMsg, Hash, Head, Role, ServerMsg } from './protocol.ts';

/** A current file of the vault. Deleted paths are not files. */
export interface RemoteFile {
  path: string;
  hash: Hash;
  size: number;
  mtime: number;
  /** The device that made this version. */
  device: string;
  seq: number;
}

export type RemoteStatus = 'connecting' | 'online' | 'offline' | 'error' | 'stopped';

export type RemoteErrorKind =
  /** The user is a reader of this vault. */
  | 'read-only'
  /** A create or rename target that already has a file. */
  | 'exists'
  /** A delete (or the delete half of a rename) of a file that another device changed meanwhile. */
  | 'changed'
  | 'not-found'
  | 'invalid-path'
  | 'offline'
  | 'failed';

export class RemoteVaultError extends Error {
  kind: RemoteErrorKind;

  constructor(kind: RemoteErrorKind, message: string) {
    super(message);
    this.name = 'RemoteVaultError';
    this.kind = kind;
  }
}

export interface ReadResult {
  data: Uint8Array;
  /** The version that was read: the base to name in the next write. */
  hash: Hash;
}

/** What became of a write. In every case `hash` is the version now at the path, and the next base. */
export type WriteResult =
  /** The caller's content is the current version. */
  | { kind: 'saved'; hash: Hash }
  /** Another device changed the file too; `data` holds both sets of changes and is the current version. */
  | { kind: 'merged'; hash: Hash; data: Uint8Array }
  /**
   * The changes could not be combined. The path holds the other device's
   * version (`data`), and the caller's content is the file at `copy`.
   */
  | { kind: 'conflict'; hash: Hash; data: Uint8Array; copy: string };

export interface RemoteVaultOptions {
  /** Server base URL, e.g. https://sync.example.com */
  url: string;
  token: string;
  vault: string;
  /** Used in the names of conflict copies. The server takes the device of a change from the token. */
  device: string;
  timers?: Timers;
  onStatus?: (status: RemoteStatus, detail?: string) => void;
  onRole?: (role: Role) => void;
  /** The list of files changed in some way. */
  onHeads?: () => void;
  /**
   * One path changed on the server: live from another device, or found
   * different after a reconnect. Not called for this client's own writes.
   */
  onChange?: (head: Head) => void;
  log?: (message: string) => void;
}

type PushMsg = Extract<ClientMsg, { t: 'push' }>;
type PushReply = Extract<ServerMsg, { t: 'ack' | 'reject' }>;

const MAX_ROUNDS = 5;
/** How many attached contents of live changes are kept for the next read. */
const INLINE_CACHE = 32;

const defaultTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
};

export class RemoteVault {
  private opts: RemoteVaultOptions;
  private timers: Timers;
  /** Every head the server reported, deletions included, by path. */
  private heads = new Map<string, Head>();
  private inline = new Map<Hash, string>();
  /** Pushes that are on their way, as `path` + newline + hash: the server announces them to their sender too. */
  private sending = new Map<string, number>();
  private ws: WebSocket | null = null;
  private generation = 0;
  private online = false;
  private stopped = true;
  private welcomed = false;
  private pending = new Map<number, { resolve: (r: PushReply) => void; reject: (e: Error) => void }>();
  private nextId = 0;
  private reconnectTimer: unknown | null = null;
  private keepalive: unknown | null = null;
  private awaitingPong = false;
  private backoff = 1000;
  private currentRole: Role = 'editor';
  private firstWelcome: { resolve: () => void; reject: (e: Error) => void } | null = null;

  constructor(opts: RemoteVaultOptions) {
    this.opts = opts;
    this.timers = opts.timers ?? defaultTimers;
  }

  /** Connect and join the vault. Resolves once the list of files is known; rejects when the server refuses. */
  start(): Promise<void> {
    this.stopped = false;
    const ready = new Promise<void>((resolve, reject) => {
      this.firstWelcome = { resolve, reject };
    });
    this.connect();
    return ready;
  }

  stop(): void {
    this.shutdown('stopped');
  }

  get role(): Role {
    return this.currentRole;
  }

  /** The current files, sorted by path. */
  files(): RemoteFile[] {
    const out: RemoteFile[] = [];
    for (const head of this.heads.values()) {
      if (head.hash !== null) out.push(toFile(head));
    }
    return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  }

  file(path: string): RemoteFile | null {
    const head = this.heads.get(path);
    return head && head.hash !== null ? toFile(head) : null;
  }

  /** The content of the current version, checked against its hash. */
  async read(path: string): Promise<ReadResult> {
    const head = this.heads.get(path);
    if (!head || head.hash === null) throw new RemoteVaultError('not-found', `no file at ${path}`);
    return { data: await this.content(head.hash), hash: head.hash };
  }

  /**
   * Replace the version the caller last read or wrote (`baseHash`) with new
   * content. When another device got there first, the two are merged if they
   * can be; if not, the caller's content is kept as a conflict copy. It is
   * never dropped.
   *
   * `merge: false` is for a text file whose lines cannot be combined one by
   * one, such as a drawing stored as Markdown: both versions are then kept.
   */
  async write(path: string, data: Uint8Array, baseHash: Hash, options: { merge?: boolean } = {}): Promise<WriteResult> {
    this.checkWritable(path);
    const mine = data;
    let content = data;
    let parent: Hash | null = baseHash;
    let merged = false;
    for (let round = 0; round <= MAX_ROUNDS; round++) {
      const reply = await this.push(path, content, parent);
      if (reply.t === 'ack') {
        return merged ? { kind: 'merged', hash: reply.hash, data: content } : { kind: 'saved', hash: reply.hash };
      }
      const theirs = reply.head?.hash ?? null;
      if (theirs === null) {
        // Deleted meanwhile, or never there. An edit beats a delete: put the caller's content back.
        parent = null;
        content = mine;
        merged = false;
        continue;
      }
      if (theirs === (await sha256(mine))) return { kind: 'saved', hash: theirs };
      const theirData = await this.content(theirs);
      const combined = round < MAX_ROUNDS && options.merge !== false ? await this.merge(path, baseHash, mine, theirData) : null;
      if (combined === null) {
        const copy = await this.keepCopy(path, mine);
        return { kind: 'conflict', hash: theirs, data: theirData, copy };
      }
      if ((await sha256(combined)) === theirs) return { kind: 'merged', hash: theirs, data: theirData };
      content = combined;
      parent = theirs;
      merged = true;
    }
    // Not reached: the last round either succeeds or keeps a copy.
    throw new RemoteVaultError('failed', `could not save ${path}`);
  }

  /** Create a file where there is none. A path that is taken is reported, never overwritten or merged. */
  async create(path: string, data: Uint8Array): Promise<{ hash: Hash }> {
    this.checkWritable(path);
    const reply = await this.push(path, data, null);
    if (reply.t === 'ack') return { hash: reply.hash };
    if (reply.head?.hash) throw new RemoteVaultError('exists', `${path} already exists`);
    throw new RemoteVaultError('failed', `could not create ${path}`);
  }

  /**
   * Delete the version the caller has seen. If another device changed the
   * file since, nothing is deleted: an edit beats a delete.
   */
  async remove(path: string, baseHash: Hash): Promise<void> {
    this.checkWritable(path);
    const reply = await this.request({ t: 'push', id: 0, path, parent: baseHash, hash: null, size: 0, mtime: Date.now() });
    if (reply.t === 'ack') {
      this.setHead({ seq: reply.seq, path, hash: null, size: 0, mtime: Date.now(), device: this.opts.device });
      return;
    }
    this.refuse(reply, path);
    if (reply.head && reply.head.hash === null) return;
    throw new RemoteVaultError('changed', `${path} was changed on another device and was not deleted`);
  }

  /**
   * Create the new path with the file's content, then delete the old one.
   * If the old one changed in between it stays, and the error says so; the
   * copy at the new path exists in that case.
   */
  async rename(from: string, to: string): Promise<{ hash: Hash }> {
    this.checkWritable(from);
    this.checkWritable(to);
    const { data, hash } = await this.read(from);
    const created = await this.create(to, data);
    await this.remove(from, hash);
    return created;
  }

  // ---------------------------------------------------------------- writing

  private checkWritable(path: string): void {
    if (this.currentRole === 'reader') throw new RemoteVaultError('read-only', 'read only: you are a reader of this vault');
    if (!validPath(path) || defaultIgnore(path)) throw new RemoteVaultError('invalid-path', `${JSON.stringify(path)} cannot be used as a file name`);
  }

  /** Push content for a path on top of `parent`. An ack updates the list of files. */
  private async push(path: string, data: Uint8Array, parent: Hash | null): Promise<{ t: 'ack'; hash: Hash } | Extract<PushReply, { t: 'reject' }>> {
    const hash = await sha256(data);
    const msg: PushMsg = { t: 'push', id: 0, path, parent, hash, size: data.length, mtime: Date.now() };
    if (data.length <= INLINE_MAX_BYTES) msg.data = toBase64(data);
    else await this.upload(hash, data);
    const reply = await this.request(msg);
    if (reply.t === 'ack') {
      this.setHead({ seq: reply.seq, path, hash, size: msg.size, mtime: msg.mtime, device: this.opts.device });
      return { t: 'ack', hash };
    }
    this.refuse(reply, path);
    // The server said what is there now: remember it, so the list is right before the change arrives.
    if (reply.head) this.setHead(reply.head);
    return reply;
  }

  /** Turn the rejections that no retry can cure into errors. A `conflict` is left to the caller. */
  private refuse(reply: Extract<PushReply, { t: 'reject' }>, path: string): void {
    if (reply.reason === 'read-only') {
      this.setRole('reader');
      throw new RemoteVaultError('read-only', 'read only: you are a reader of this vault');
    }
    if (reply.reason !== 'conflict') throw new RemoteVaultError('failed', `the server refused ${path}: ${reply.reason}`);
  }

  /** Both sets of changes in one text, or null when they cannot be combined. */
  private async merge(path: string, baseHash: Hash, mine: Uint8Array, theirs: Uint8Array): Promise<Uint8Array | null> {
    if (!isTextPath(path)) return null;
    let base: Uint8Array;
    try {
      base = await this.content(baseHash);
    } catch {
      // The base is no longer stored (history is thinned out): nothing to merge against.
      return null;
    }
    const baseText = decodeText(base);
    const mineText = decodeText(mine);
    const theirText = decodeText(theirs);
    if (baseText === null || mineText === null || theirText === null) return null;
    const merged = mergeText(baseText, mineText, theirText);
    return merged === null ? null : new TextEncoder().encode(merged);
  }

  private async keepCopy(path: string, mine: Uint8Array): Promise<string> {
    const copy = conflictPath(path, this.opts.device);
    for (let n = 0; n < MAX_ROUNDS; n++) {
      // A second copy within the same second gets a number.
      const name = n === 0 ? copy : numbered(copy, n + 1);
      const reply = await this.push(name, mine, null);
      if (reply.t === 'ack') return name;
    }
    throw new RemoteVaultError('failed', `could not keep a conflict copy of ${path}`);
  }

  // ---------------------------------------------------------------- connection

  private connect(): void {
    if (this.stopped) return;
    const gen = ++this.generation;
    this.status('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.base().replace(/^http/, 'ws') + '/ws');
    } catch (err) {
      this.shutdown('error', `bad server URL: ${errText(err)}`);
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      if (gen !== this.generation) return;
      this.awaitingPong = false;
      // Everything, every time: there is no local state to catch up from.
      this.send({ t: 'hello', token: this.opts.token, vault: this.opts.vault, device: this.opts.device, epoch: null, since: 0 });
    };
    ws.onmessage = (event) => {
      if (gen !== this.generation) return;
      this.awaitingPong = false;
      let msg: ServerMsg;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      this.onMessage(msg);
    };
    ws.onclose = () => {
      if (gen === this.generation) this.dropConnection('connection closed');
    };
    ws.onerror = () => {
      // onclose follows.
    };
    if (!this.keepalive) {
      this.keepalive = this.timers.setInterval(() => {
        if (!this.ws || this.ws.readyState !== 1) return;
        if (this.awaitingPong) {
          this.dropConnection('server not responding');
          return;
        }
        this.awaitingPong = true;
        this.send({ t: 'ping' });
      }, 20_000);
    }
  }

  private onMessage(msg: ServerMsg): void {
    switch (msg.t) {
      case 'welcome': {
        this.online = true;
        this.backoff = 1000;
        this.setRole(msg.role ?? 'editor');
        const before = this.heads;
        this.heads = new Map();
        for (const head of msg.changes) {
          if (usable(head)) this.heads.set(head.path, strip(head));
        }
        if (this.welcomed) {
          // What other devices did while the connection was down.
          for (const head of this.heads.values()) {
            const old = before.get(head.path);
            if ((old?.hash ?? null) !== head.hash) this.opts.onChange?.(head);
          }
          for (const old of before.values()) {
            if (old.hash !== null && !this.heads.has(old.path)) {
              this.opts.onChange?.({ ...old, hash: null, size: 0 });
            }
          }
        }
        this.welcomed = true;
        this.status('online');
        this.opts.onHeads?.();
        this.firstWelcome?.resolve();
        this.firstWelcome = null;
        break;
      }
      case 'change': {
        const head = msg.change;
        if (!usable(head)) break;
        const known = this.heads.get(head.path);
        if (known && known.seq >= head.seq) break;
        if (head.data !== undefined && head.hash !== null) this.remember(head.hash, head.data);
        this.heads.set(head.path, strip(head));
        this.opts.onHeads?.();
        // The server tells the sender about its own change as well, before the ack. That is not news.
        if (!this.sending.has(key(head.path, head.hash))) this.opts.onChange?.(strip(head));
        break;
      }
      case 'ack':
      case 'reject': {
        const waiter = this.pending.get(msg.id);
        if (waiter) {
          this.pending.delete(msg.id);
          waiter.resolve(msg);
        }
        break;
      }
      case 'error':
        this.log(`server error: ${msg.message}`);
        // Retrying with the same token and vault cannot succeed.
        if (/auth|token|vault/i.test(msg.message)) this.shutdown('error', msg.message);
        break;
      case 'pong':
        break;
    }
  }

  private dropConnection(reason: string): void {
    const ws = this.ws;
    this.ws = null;
    this.online = false;
    this.generation++;
    for (const waiter of this.pending.values()) waiter.reject(new RemoteVaultError('offline', reason));
    this.pending.clear();
    try {
      ws?.close();
    } catch {
      // already closed
    }
    if (this.stopped) return;
    this.status('offline', reason);
    if (this.reconnectTimer) this.timers.clearTimeout(this.reconnectTimer);
    const delay = this.backoff * (0.5 + Math.random());
    this.backoff = Math.min(this.backoff * 2, 30_000);
    this.reconnectTimer = this.timers.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private shutdown(status: 'stopped' | 'error', detail?: string): void {
    this.stopped = true;
    if (this.reconnectTimer) this.timers.clearTimeout(this.reconnectTimer);
    if (this.keepalive) this.timers.clearInterval(this.keepalive);
    this.reconnectTimer = this.keepalive = null;
    this.dropConnection(detail ?? status);
    this.status(status, detail);
    this.firstWelcome?.reject(new RemoteVaultError(status === 'error' ? 'failed' : 'offline', detail ?? status));
    this.firstWelcome = null;
  }

  private send(msg: ClientMsg): void {
    this.ws?.send(JSON.stringify(msg));
  }

  private async request(msg: PushMsg): Promise<PushReply> {
    const mark = key(msg.path, msg.hash);
    this.sending.set(mark, (this.sending.get(mark) ?? 0) + 1);
    try {
      return await this.exchange(msg);
    } finally {
      const left = (this.sending.get(mark) ?? 1) - 1;
      if (left > 0) this.sending.set(mark, left);
      else this.sending.delete(mark);
    }
  }

  private exchange(msg: PushMsg): Promise<PushReply> {
    const ws = this.ws;
    if (!ws || ws.readyState !== 1 || !this.online) return Promise.reject(new RemoteVaultError('offline', 'not connected to the server'));
    const id = ++this.nextId;
    return new Promise<PushReply>((resolve, reject) => {
      const timer = this.timers.setTimeout(() => {
        this.pending.delete(id);
        reject(new RemoteVaultError('offline', 'the server did not answer'));
      }, 30_000);
      this.pending.set(id, {
        resolve: (r) => {
          this.timers.clearTimeout(timer);
          resolve(r);
        },
        reject: (e) => {
          this.timers.clearTimeout(timer);
          reject(e);
        },
      });
      ws.send(JSON.stringify({ ...msg, id }));
    });
  }

  // ---------------------------------------------------------------- contents

  /** The bytes with this hash: from a live change that carried them, else downloaded. Verified either way. */
  private async content(hash: Hash): Promise<Uint8Array> {
    const attached = this.inline.get(hash);
    if (attached !== undefined) {
      try {
        const data = fromBase64(attached);
        if ((await sha256(data)) === hash) return data;
      } catch {
        // fall through to a download
      }
      this.inline.delete(hash);
    }
    let res: Response;
    try {
      res = await fetch(this.blobUrl(hash), { headers: { Authorization: `Bearer ${this.opts.token}` } });
    } catch (err) {
      throw new RemoteVaultError('offline', errText(err));
    }
    if (!res.ok) throw new RemoteVaultError(res.status === 404 ? 'not-found' : 'failed', `download failed: HTTP ${res.status}`);
    const data = new Uint8Array(await res.arrayBuffer());
    if ((await sha256(data)) !== hash) throw new RemoteVaultError('failed', 'downloaded content does not match its hash');
    return data;
  }

  private async upload(hash: Hash, data: Uint8Array): Promise<void> {
    const headers = { Authorization: `Bearer ${this.opts.token}` };
    try {
      const head = await fetch(this.blobUrl(hash), { method: 'HEAD', headers });
      if (head.ok) return;
      const put = await fetch(this.blobUrl(hash), {
        method: 'PUT',
        headers: { ...headers, 'Content-Type': 'application/octet-stream' },
        body: data as BodyInit,
      });
      if (put.status === 403) throw new RemoteVaultError('read-only', 'read only: you are a reader of this vault');
      if (!put.ok) throw new RemoteVaultError('failed', `upload failed: HTTP ${put.status}`);
    } catch (err) {
      if (err instanceof RemoteVaultError) throw err;
      throw new RemoteVaultError('offline', errText(err));
    }
  }

  private remember(hash: Hash, data: string): void {
    this.inline.delete(hash);
    this.inline.set(hash, data);
    if (this.inline.size > INLINE_CACHE) this.inline.delete(this.inline.keys().next().value as Hash);
  }

  // ---------------------------------------------------------------- helpers

  private setHead(head: Head): void {
    if (!usable(head)) return;
    const known = this.heads.get(head.path);
    // Usually the server's own announcement of the change came first, and it knows the device's real name.
    if (known && known.seq >= head.seq) return;
    this.heads.set(head.path, strip(head));
    this.opts.onHeads?.();
  }

  private base(): string {
    return this.opts.url.replace(/\/+$/, '');
  }

  private blobUrl(hash: Hash): string {
    return `${this.base()}/v/${this.opts.vault}/blob/${hash}`;
  }

  private setRole(role: Role): void {
    this.currentRole = role;
    this.opts.onRole?.(role);
  }

  private status(status: RemoteStatus, detail?: string): void {
    this.opts.onStatus?.(status, detail);
  }

  private log(message: string): void {
    this.opts.log?.(message);
  }
}

/** A head this client shows and works with: a valid path outside dot-folders. */
function usable(head: Head): boolean {
  return validPath(head.path) && !defaultIgnore(head.path);
}

/** The head without attached content, which is kept separately and only for a while. */
function strip(head: Head): Head {
  if (head.data === undefined) return head;
  const { data: _data, ...rest } = head;
  return rest;
}

function toFile(head: Head): RemoteFile {
  return { path: head.path, hash: head.hash as Hash, size: head.size, mtime: head.mtime, device: head.device, seq: head.seq };
}

function key(path: string, hash: Hash | null): string {
  return `${path}\n${hash ?? ''}`;
}

function numbered(path: string, n: number): string {
  const slash = path.lastIndexOf('/');
  const dot = path.lastIndexOf('.');
  return dot > slash + 1 ? `${path.slice(0, dot)} ${n}${path.slice(dot)}` : `${path} ${n}`;
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
