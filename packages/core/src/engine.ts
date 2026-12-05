import { sha256 } from './hash.ts';
import { decodeText, isTextPath, mergeText } from './merge.ts';
import { INLINE_MAX_BYTES, fromBase64, toBase64, validPath } from './protocol.ts';
import type { ClientMsg, Hash, Head, Role, ServerMsg } from './protocol.ts';

export interface FileStat {
  path: string;
  mtime: number;
  size: number;
}

/** The vault as the engine sees it. Paths are vault-relative with forward slashes. */
export interface VaultFS {
  list(): Promise<FileStat[]>;
  stat(path: string): Promise<FileStat | null>;
  read(path: string): Promise<Uint8Array>;
  write(path: string, data: Uint8Array, mtime?: number): Promise<void>;
  remove(path: string): Promise<void>;
}

export interface SyncState {
  /** Identity of the server-side vault this state belongs to. */
  epoch: string | null;
  /** Every server change up to this sequence number has been applied locally. */
  seq: number;
  /** Last content agreed with the server per path, plus the local stat seen at that time. */
  files: Record<string, { hash: Hash; mtime: number; size: number }>;
}

export interface StateStore {
  load(): Promise<SyncState | null>;
  save(state: SyncState): Promise<void>;
}

/**
 * Timer functions the engine uses. Browsers slow the normal ones down, to as
 * little as once a minute, in windows that are hidden; a host can supply
 * timers that keep their pace there.
 */
export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

const defaultTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
};

export type Status = 'offline' | 'connecting' | 'syncing' | 'idle' | 'error' | 'stopped';

export interface EngineOptions {
  /** Server base URL, e.g. https://sync.example.com */
  url: string;
  token: string;
  vault: string;
  device: string;
  fs: VaultFS;
  store: StateStore;
  /**
   * How long a local change waits before it is pushed. Changes to the same
   * path within this window travel as one push; the timer is not restarted by
   * further changes, so continuous typing still syncs every pushDelayMs.
   */
  pushDelayMs?: number;
  ignore?: (path: string) => boolean;
  timers?: Timers;
  onStatus?: (status: Status, detail?: string) => void;
  /** Called while the changes received on joining are applied: how many are finished, out of how many. */
  onProgress?: (done: number, total: number) => void;
  /** Called with the user's role in the vault each time the server reports it. */
  onRole?: (role: Role) => void;
  log?: (message: string) => void;
  /** Asked before propagating the deletion of most of the vault. Default: refuse. */
  confirmMassDelete?: (missing: number, tracked: number) => Promise<boolean>;
}

type PushReply = Extract<ServerMsg, { t: 'ack' | 'reject' }>;

const MAX_ATTEMPTS = 5;

export function defaultIgnore(path: string): boolean {
  return path.split('/').some((seg) => seg.startsWith('.'));
}

export class SyncEngine {
  private opts: EngineOptions;
  private state: SyncState = { epoch: null, seq: 0, files: {} };
  private ws: WebSocket | null = null;
  private generation = 0;
  private online = false;
  private stopped = true;
  private queue: Promise<void> = Promise.resolve();
  private pending = new Map<number, { resolve: (r: PushReply) => void; reject: (e: Error) => void }>();
  private nextId = 0;
  private debounce = new Map<string, unknown>();
  private saveTimer: unknown | null = null;
  private reconnectTimer: unknown | null = null;
  private keepalive: unknown | null = null;
  private awaitingPong = false;
  private backoff = 1000;
  private timers: Timers;
  /** A reader receives changes but sends none. Until the server says otherwise, assume the vault is writable. */
  private role: Role = 'editor';

  constructor(opts: EngineOptions) {
    this.opts = opts;
    this.timers = opts.timers ?? defaultTimers;
  }

  async start(): Promise<void> {
    this.state = (await this.opts.store.load()) ?? { epoch: null, seq: 0, files: {} };
    this.stopped = false;
    this.backoff = 1000;
    this.connect();
  }

  async stop(): Promise<void> {
    if (this.stopped) {
      await this.idle();
      return;
    }
    this.shutdown('stopped');
    await this.idle();
    await this.opts.store.save(this.state);
  }

  /** Tell the engine a local path may have changed (created, modified, deleted, either side of a rename). */
  notifyLocal(path: string): void {
    if (this.stopped || !validPath(path) || this.ignored(path)) return;
    if (this.debounce.has(path)) return;
    this.debounce.set(
      path,
      this.timers.setTimeout(() => {
        this.debounce.delete(path);
        // Offline changes are picked up by the full scan on reconnect.
        if (!this.online) return;
        const gen = this.generation;
        this.enqueue(() => this.pushLocal(path), gen);
      }, this.opts.pushDelayMs ?? 150),
    );
  }

  /** Compare the whole vault against the last synced state and push differences. */
  syncNow(): Promise<void> {
    if (this.online) {
      const gen = this.generation;
      this.enqueue(() => this.scanLocal(gen), gen);
    }
    return this.idle();
  }

  /** Push everything reported through notifyLocal right away, without waiting out the debounce. */
  flush(): Promise<void> {
    const paths = [...this.debounce.keys()];
    for (const timer of this.debounce.values()) this.timers.clearTimeout(timer);
    this.debounce.clear();
    if (this.online) {
      const gen = this.generation;
      for (const path of paths) this.enqueue(() => this.pushLocal(path), gen);
    }
    return this.idle();
  }

  /** Reconnect now instead of waiting out the backoff, e.g. when the network or the window comes back. */
  wake(): void {
    if (this.stopped || this.ws || !this.reconnectTimer) return;
    this.timers.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.backoff = 1000;
    this.connect();
  }

  /** Resolves once all queued work has finished. */
  async idle(): Promise<void> {
    let seen: Promise<void>;
    do {
      seen = this.queue;
      await seen;
    } while (seen !== this.queue);
  }

  // ---------------------------------------------------------------- connection

  private connect(): void {
    if (this.stopped) return;
    const gen = ++this.generation;
    this.status('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.opts.url.replace(/^http/, 'ws').replace(/\/+$/, '') + '/ws');
    } catch (err) {
      this.status('error', `bad server URL: ${errText(err)}`);
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      if (gen !== this.generation) return;
      this.awaitingPong = false;
      this.send({
        t: 'hello',
        token: this.opts.token,
        vault: this.opts.vault,
        device: this.opts.device,
        epoch: this.state.epoch,
        since: this.state.seq,
      });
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
      this.onMessage(msg, gen);
    };
    ws.onclose = () => {
      if (gen === this.generation) this.dropConnection('connection closed');
    };
    ws.onerror = () => {
      // onclose follows; nothing to do here.
    };
    if (!this.keepalive) {
      this.keepalive = this.timers.setInterval(() => {
        if (!this.ws || this.ws.readyState !== 1) return;
        // Judged by "did anything arrive since the last ping", not by the clock,
        // so a slowed-down timer can never make a healthy connection look dead.
        if (this.awaitingPong) {
          this.dropConnection('server not responding');
          return;
        }
        this.awaitingPong = true;
        this.send({ t: 'ping' });
      }, 20_000);
    }
  }

  private onMessage(msg: ServerMsg, gen: number): void {
    switch (msg.t) {
      case 'welcome':
        this.online = true;
        this.setRole(msg.role ?? 'editor');
        this.status('syncing');
        this.enqueue(async () => {
          if (msg.epoch !== this.state.epoch) {
            // A different (new or re-created) server vault: nothing we remember
            // about it is valid. Forgetting our bases makes every local file
            // look new, so nothing local can be deleted by the mismatch.
            this.state = { epoch: msg.epoch, seq: 0, files: {} };
          }
          const total = msg.changes.length;
          if (total > 0) this.opts.onProgress?.(0, total);
          let done = 0;
          for (const change of msg.changes) {
            await this.applyRemote(change);
            this.state.seq = Math.max(this.state.seq, change.seq);
            this.opts.onProgress?.(++done, total);
          }
          this.state.seq = Math.max(this.state.seq, msg.seq);
          await this.scanLocal(gen);
          this.backoff = 1000;
          this.scheduleSave();
          if (gen === this.generation && this.online) this.status('idle');
        }, gen);
        break;
      case 'change':
        this.enqueue(async () => {
          await this.applyRemote(msg.change);
          this.state.seq = Math.max(this.state.seq, msg.change.seq);
          this.scheduleSave();
        }, gen);
        break;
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
        if (/auth|token|vault/i.test(msg.message)) {
          // Retrying with the same credentials cannot succeed.
          this.shutdown('error', msg.message);
        }
        break;
      case 'pong':
        break;
    }
  }

  /** Close the current connection and schedule a reconnect; the next welcome resyncs from state.seq. */
  private dropConnection(reason: string): void {
    const ws = this.ws;
    this.ws = null;
    this.online = false;
    this.generation++;
    for (const waiter of this.pending.values()) waiter.reject(new Error(reason));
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

  private shutdown(status: Status, detail?: string): void {
    this.stopped = true;
    if (this.reconnectTimer) this.timers.clearTimeout(this.reconnectTimer);
    if (this.keepalive) this.timers.clearInterval(this.keepalive);
    if (this.saveTimer) this.timers.clearTimeout(this.saveTimer);
    this.reconnectTimer = this.keepalive = this.saveTimer = null;
    for (const timer of this.debounce.values()) this.timers.clearTimeout(timer);
    this.debounce.clear();
    this.dropConnection(status);
    this.status(status, detail);
    if (status === 'error') {
      this.opts.store.save(this.state).catch((err) => this.log(`could not save sync state: ${errText(err)}`));
    }
  }

  private send(msg: ClientMsg): void {
    this.ws?.send(JSON.stringify(msg));
  }

  /**
   * All sync work runs strictly one job at a time. A job that fails while its
   * connection is still current drops the connection, so the reconnect replays
   * everything after the last sequence number that was fully applied.
   */
  private enqueue(job: () => Promise<void>, gen: number): void {
    this.queue = this.queue.then(async () => {
      try {
        await job();
      } catch (err) {
        this.log(`sync job failed: ${errText(err)}`);
        if (gen === this.generation && !this.stopped) this.dropConnection(errText(err));
      }
    });
  }

  // ---------------------------------------------------------------- sync logic

  /** Bring one path in line with a server head, merging if it also changed locally. */
  private async applyRemote(head: Head, attempt = 0): Promise<void> {
    const path = head.path;
    if (!validPath(path) || this.ignored(path)) return;
    const base = this.state.files[path]?.hash ?? null;
    if (base === head.hash) return;

    const stat = await this.opts.fs.stat(path);
    const localData = stat ? await this.opts.fs.read(path) : null;
    const local = localData ? await sha256(localData) : null;

    if (local === head.hash) {
      this.setBase(path, head.hash, stat);
      return;
    }
    if (local === base) {
      // Unchanged locally since the last sync: take the server version.
      if (head.hash === null) {
        await this.opts.fs.remove(path);
        this.setBase(path, null, null);
      } else {
        await this.writeFromServer(head);
      }
      return;
    }

    // Changed on both sides.
    if (head.hash === null) {
      // Deleted remotely, edited locally: the edit wins.
      this.setBase(path, null, null);
      await this.pushLocal(path, attempt + 1);
      return;
    }
    if (localData === null) {
      // Deleted locally, edited remotely: the edit wins.
      await this.writeFromServer(head);
      return;
    }

    const remoteData = await this.content(head);
    if (isTextPath(path)) {
      const baseData = base ? await this.download(base).catch(() => null) : null;
      const baseText = baseData ? decodeText(baseData) : '';
      const localText = decodeText(localData);
      const remoteText = decodeText(remoteData);
      if (baseText !== null && localText !== null && remoteText !== null) {
        const merged = mergeText(baseText, localText, remoteText);
        if (merged !== null) {
          await this.opts.fs.write(path, new TextEncoder().encode(merged));
          // Base is now the server version; the merged text is a local edit on top of it.
          this.state.files[path] = { hash: head.hash, mtime: -1, size: -1 };
          await this.pushLocal(path, attempt + 1);
          return;
        }
      }
    }

    // Unmergeable: keep the server version in place and the local one beside it.
    const copy = conflictPath(path, this.opts.device);
    this.log(`conflict on ${path}; local version kept as ${copy}`);
    await this.opts.fs.write(copy, localData);
    await this.opts.fs.write(path, remoteData, head.mtime);
    this.setBase(path, head.hash, await this.opts.fs.stat(path));
    await this.pushLocal(copy, attempt + 1);
  }

  /** Push one path if its content differs from the last synced state. */
  private async pushLocal(path: string, attempt = 0): Promise<void> {
    // In a read-only vault nothing is sent. The local file is left exactly as it is,
    // and its base is not touched, so it still counts as a local edit if the server
    // later changes the same path.
    if (this.role === 'reader') return;
    if (!validPath(path) || this.ignored(path)) return;
    const entry = this.state.files[path];
    const base = entry?.hash ?? null;
    const stat = await this.opts.fs.stat(path);
    const data = stat ? await this.opts.fs.read(path) : null;
    const hash = data ? await sha256(data) : null;
    if (hash === base) {
      this.setBase(path, hash, stat);
      return;
    }
    const inline = data !== null && data.length <= INLINE_MAX_BYTES;
    if (data && hash && !inline) await this.upload(hash, data);
    const reply = await this.request({
      t: 'push',
      id: 0,
      path,
      parent: base,
      hash,
      size: data?.length ?? 0,
      mtime: stat?.mtime ?? Date.now(),
      ...(data && inline ? { data: toBase64(data) } : {}),
    });
    if (reply.t === 'ack') {
      this.setBase(path, hash, stat);
      this.scheduleSave();
      return;
    }
    if (reply.reason === 'read-only') {
      // The role changed while connected. The file stays as it is and is not sent again.
      this.log(`${path} was not sent: this vault is read-only for you`);
      this.setRole('reader');
      return;
    }
    if (reply.reason !== 'conflict') throw new Error(`push of ${path} rejected: ${reply.reason}`);
    if (attempt >= MAX_ATTEMPTS) throw new Error(`could not settle ${path} after ${MAX_ATTEMPTS} attempts`);
    const head: Head = reply.head ?? { seq: 0, path, hash: null, size: 0, mtime: 0, device: '' };
    await this.applyRemote(head, attempt);
  }

  private async scanLocal(gen: number): Promise<void> {
    // Nothing would be pushed, so there is nothing to look for (and no mass deletion to confirm).
    if (this.role === 'reader') return;
    const files = (await this.opts.fs.list()).filter((f) => validPath(f.path) && !this.ignored(f.path));
    const present = new Set(files.map((f) => f.path));
    const tracked = Object.keys(this.state.files);
    const missing = tracked.filter((p) => !present.has(p) && !this.ignored(p));

    if (missing.length >= 20 && missing.length > tracked.length / 2) {
      const confirmed = (await this.opts.confirmMassDelete?.(missing.length, tracked.length)) ?? false;
      if (!confirmed) {
        this.shutdown('error', `${missing.length} of ${tracked.length} synced files are missing locally; sync paused`);
        return;
      }
    }

    for (const file of files) {
      if (gen !== this.generation) return;
      const entry = this.state.files[file.path];
      if (entry && entry.mtime === file.mtime && entry.size === file.size) continue;
      await this.pushLocal(file.path);
    }
    for (const path of missing) {
      if (gen !== this.generation) return;
      await this.pushLocal(path);
    }
  }

  private async writeFromServer(head: Head): Promise<void> {
    const data = await this.content(head);
    await this.opts.fs.write(head.path, data, head.mtime);
    this.setBase(head.path, head.hash, await this.opts.fs.stat(head.path));
  }

  /** The content of a non-deleted head: taken from the message if attached and intact, else downloaded. */
  private async content(head: Head): Promise<Uint8Array> {
    const hash = head.hash as Hash;
    if (head.data !== undefined) {
      try {
        const data = fromBase64(head.data);
        if ((await sha256(data)) === hash) return data;
      } catch {
        // fall through to a normal download
      }
    }
    return this.download(hash);
  }

  private setBase(path: string, hash: Hash | null, stat: FileStat | null): void {
    if (hash === null) delete this.state.files[path];
    else this.state.files[path] = { hash, mtime: stat?.mtime ?? -1, size: stat?.size ?? -1 };
  }

  // ---------------------------------------------------------------- transport

  private request(msg: Extract<ClientMsg, { t: 'push' }>): Promise<PushReply> {
    const ws = this.ws;
    if (!ws || ws.readyState !== 1 || !this.online) return Promise.reject(new Error('offline'));
    const id = ++this.nextId;
    return new Promise<PushReply>((resolve, reject) => {
      const timer = this.timers.setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('server did not answer push'));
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

  private blobUrl(hash: Hash): string {
    return `${this.opts.url.replace(/\/+$/, '')}/v/${this.opts.vault}/blob/${hash}`;
  }

  private async upload(hash: Hash, data: Uint8Array): Promise<void> {
    const headers = { Authorization: `Bearer ${this.opts.token}` };
    const head = await fetch(this.blobUrl(hash), { method: 'HEAD', headers });
    if (head.ok) return;
    const put = await fetch(this.blobUrl(hash), {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/octet-stream' },
      body: data as BodyInit,
    });
    if (!put.ok) throw new Error(`upload failed: HTTP ${put.status}`);
  }

  private async download(hash: Hash): Promise<Uint8Array> {
    const res = await fetch(this.blobUrl(hash), { headers: { Authorization: `Bearer ${this.opts.token}` } });
    if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
    const data = new Uint8Array(await res.arrayBuffer());
    if ((await sha256(data)) !== hash) throw new Error('downloaded content does not match its hash');
    return data;
  }

  // ---------------------------------------------------------------- helpers

  private ignored(path: string): boolean {
    return (this.opts.ignore ?? defaultIgnore)(path);
  }

  private scheduleSave(): void {
    if (this.saveTimer || this.stopped) return;
    this.saveTimer = this.timers.setTimeout(() => {
      this.saveTimer = null;
      this.opts.store.save(this.state).catch((err) => this.log(`could not save sync state: ${errText(err)}`));
    }, 1000);
  }

  private setRole(role: Role): void {
    this.role = role;
    this.opts.onRole?.(role);
  }

  private status(status: Status, detail?: string): void {
    this.opts.onStatus?.(status, detail);
  }

  private log(message: string): void {
    this.opts.log?.(message);
  }
}

/** The name of the copy that keeps a version which could not be merged: `<name> (conflict <device> <YYYYMMDD-HHMMSS>)<ext>`. */
export function conflictPath(path: string, device: string): string {
  const slash = path.lastIndexOf('/');
  const dot = path.lastIndexOf('.');
  const hasExt = dot > slash + 1;
  const stem = hasExt ? path.slice(0, dot) : path;
  const ext = hasExt ? path.slice(dot) : '';
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const safeDevice = device.replace(/[^A-Za-z0-9_-]/g, '') || 'device';
  return `${stem} (conflict ${safeDevice} ${stamp})${ext}`;
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
