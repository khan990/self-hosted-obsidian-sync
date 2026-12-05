// Saving the open document as it changes: the first unsaved change is written
// 150 ms later, and while changes keep coming a write follows every 150 ms,
// one at a time. This is the pace at which the plugin pushes, so other
// devices see browser edits as quickly as edits made in Obsidian.

import type { Hash } from '@vaultsync/core/protocol';
import { RemoteVaultError } from '@vaultsync/core/remote-vault';
import type { RemoteVault, WriteResult } from '@vaultsync/core/remote-vault';

export const SAVE_DELAY_MS = 150;

export type SaveState = 'saved' | 'pending' | 'saving' | 'error';

export interface SaverOptions {
  vault: RemoteVault;
  path: string;
  /** The version the document was loaded from. */
  base: Hash;
  /** False for a file whose lines cannot be combined one by one (a drawing): on a clash both versions are kept. */
  merge?: boolean;
  /** The document as it is now. Asked at the moment a write starts. */
  content: () => Uint8Array;
  onState: (state: SaveState, detail?: string) => void;
  /**
   * A write was answered. `sent` is what was written. For `merged` and
   * `conflict` the document on screen must take over `result.data`.
   */
  onResult: (result: WriteResult, sent: Uint8Array) => void | Promise<void>;
  /** The session is no longer accepted, or the user became a reader. Nothing more will be saved. */
  onRefused?: (error: RemoteVaultError) => void;
}

export class Saver {
  private opts: SaverOptions;
  private base: Hash;
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private stopped = false;

  constructor(opts: SaverOptions) {
    this.opts = opts;
    this.base = opts.base;
  }

  /** The version the next write will name as its parent. */
  get baseHash(): Hash {
    return this.base;
  }

  /** True while something is not yet on the server. */
  get busy(): boolean {
    return this.dirty || this.running !== null;
  }

  /** The document changed. */
  changed(): void {
    if (this.stopped) return;
    // Said once per burst of changes, not once per keystroke.
    if (!this.dirty && !this.running) this.opts.onState('pending');
    this.dirty = true;
    this.schedule(SAVE_DELAY_MS);
  }

  /** The document was replaced by a version that is already on the server. */
  rebase(hash: Hash): void {
    this.base = hash;
  }

  /** Write whatever is unsaved now, and wait for it. Used before leaving the document. */
  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    while (this.running || this.dirty) {
      if (!this.running) this.start();
      await this.running;
      if (this.stopped) return;
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(ms: number): void {
    if (this.timer || this.running || this.stopped) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.start();
    }, ms);
  }

  private start(): void {
    if (this.running || !this.dirty || this.stopped) return;
    this.running = this.write().finally(() => {
      this.running = null;
      if (this.dirty && !this.stopped) this.schedule(SAVE_DELAY_MS);
    });
  }

  private async write(): Promise<void> {
    this.dirty = false;
    const sent = this.opts.content();
    this.opts.onState('saving');
    try {
      const result = await this.opts.vault.write(this.opts.path, sent, this.base, { merge: this.opts.merge });
      this.base = result.hash;
      await this.opts.onResult(result, sent);
      if (!this.dirty) this.opts.onState('saved');
    } catch (err) {
      // Still unsaved: it is tried again when the user types, or when the connection returns.
      this.dirty = true;
      const error = err instanceof RemoteVaultError ? err : new RemoteVaultError('failed', String(err));
      if (error.kind === 'read-only' || /token|auth/i.test(error.message)) {
        this.stopped = true;
        this.opts.onRefused?.(error);
      }
      this.opts.onState('error', error.kind === 'offline' ? 'Offline: changes are kept here until the connection returns' : error.message);
      // Do not hammer a server that is not there.
      if (!this.stopped) {
        this.dirty = true;
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
  }
}
