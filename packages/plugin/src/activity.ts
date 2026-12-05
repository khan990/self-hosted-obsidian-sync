// "Changes sent and received today", counted on this device by watching what
// the engine does to the files and to its saved state. Nothing here needs
// Obsidian, so it runs under `node --test`.

import type { FileStat, StateStore, Status, SyncState, VaultFS } from '@vaultsync/core/engine';

export interface DayCounts {
  /** Local calendar day, `YYYY-MM-DD`. */
  day: string;
  sent: number;
  received: number;
}

export type Direction = 'sent' | 'received';

export function dayKey(now: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** Saved counts, or zeros when they are missing, damaged or from another day. */
export function countsFor(raw: unknown, now: Date): DayCounts {
  const day = dayKey(now);
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Partial<DayCounts>;
  const count = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
  if (saved.day !== day) return { day, sent: 0, received: 0 };
  return { day, sent: count(saved.sent), received: count(saved.received) };
}

/** The counts with `n` more changes; yesterday's counts start again from zero. */
export function addCounts(counts: DayCounts, direction: Direction, n: number, now: Date): DayCounts {
  const today = countsFor(counts, now);
  return { ...today, [direction]: today[direction] + n };
}

export function countsText(counts: DayCounts): string {
  return `${counts.sent.toLocaleString('en-US')} sent · ${counts.received.toLocaleString('en-US')} received`;
}

/**
 * Counts changes by standing between the engine and its file system and state
 * store. The engine has no event for "a change was sent", so this is worked
 * out from what it does:
 *
 * - **Received**: the engine removes a file, or writes one. It writes a
 *   server version with that version's modification time. A write without
 *   one is either a merge into an existing file (a received change) or a
 *   conflict copy beside it (not one).
 * - **Sent**: a path's agreed hash differs between two saves of the sync
 *   state although the engine did not write that path from the server. Paths
 *   the engine merely found to be equal to the server's while catching up
 *   after joining are left out: nothing travelled for them.
 *
 * It is a close estimate, not an audit: a file received and then edited
 * within the same second counts once.
 */
export class ActivityTracker {
  private onCount: (direction: Direction, n: number) => void;
  private epoch: string | null = null;
  private known = new Map<string, string>();
  /** Paths the engine wrote from the server or removed since the last save. */
  private fromServer = new Set<string>();
  /** Paths the engine looked at while applying the changes received on joining. */
  private seenInCatchUp = new Set<string>();
  /** Merged files and conflict copies: the engine pushes these even during catch-up. */
  private pushed = new Set<string>();
  private catchingUp = false;

  constructor(onCount: (direction: Direction, n: number) => void) {
    this.onCount = onCount;
  }

  /** Feed the engine's `onProgress` here. */
  progress(done: number, total: number): void {
    this.catchingUp = done < total;
  }

  /** Feed the engine's `onStatus` here: a catch-up cut short by a lost connection is over. */
  status(status: Status): void {
    if (status !== 'syncing') this.catchingUp = false;
  }

  wrapFs(fs: VaultFS): VaultFS {
    return {
      list: () => fs.list(),
      read: (path) => fs.read(path),
      stat: (path): Promise<FileStat | null> => {
        if (this.catchingUp) this.seenInCatchUp.add(path);
        return fs.stat(path);
      },
      write: async (path, data, mtime) => {
        if (mtime !== undefined) {
          await fs.write(path, data, mtime);
          this.fromServer.add(path);
          this.onCount('received', 1);
          return;
        }
        const merge = (await fs.stat(path)) !== null;
        await fs.write(path, data);
        this.pushed.add(path);
        if (merge) this.onCount('received', 1);
      },
      remove: async (path) => {
        await fs.remove(path);
        this.fromServer.add(path);
        this.onCount('received', 1);
      },
    };
  }

  wrapStore(store: StateStore): StateStore {
    return {
      load: async () => {
        const state = await store.load();
        this.remember(state);
        return state;
      },
      save: async (state) => {
        this.compare(state);
        await store.save(state);
      },
    };
  }

  private remember(state: SyncState | null): void {
    this.epoch = state?.epoch ?? null;
    this.known = new Map(Object.entries(state?.files ?? {}).map(([path, entry]) => [path, entry.hash]));
  }

  private compare(state: SyncState): void {
    // Another copy of the vault: nothing remembered about the old one says what was sent to this one.
    const before = state.epoch === this.epoch ? this.known : new Map<string, string>();
    let sent = 0;
    const count = (path: string): void => {
      if (this.fromServer.has(path)) return;
      if (this.seenInCatchUp.has(path) && !this.pushed.has(path)) return;
      sent++;
    };
    for (const [path, entry] of Object.entries(state.files)) {
      if (before.get(path) !== entry.hash) count(path);
    }
    for (const path of before.keys()) {
      if (!(path in state.files)) count(path);
    }
    this.remember(state);
    this.fromServer.clear();
    this.pushed.clear();
    if (!this.catchingUp) this.seenInCatchUp.clear();
    if (sent > 0) this.onCount('sent', sent);
  }
}
