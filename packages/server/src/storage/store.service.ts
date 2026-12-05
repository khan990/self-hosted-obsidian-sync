import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import * as nodePath from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Injectable } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import type { Hash, Head } from '@vaultsync/core/protocol';
import { ServerConfig } from '../config/server-config.ts';

export type PushResult =
  | { ok: true; seq: number; change: Head | null } // change is null when the push was a no-op
  | { ok: false; head: Head | null };

/** Who a change is attributed to. */
export interface Author {
  user: string;
  device: string;
  deviceId: number;
}

const HOUR_MS = 60 * 60 * 1000;

/** The hour bucket a moment falls into, as used by the change counters. */
export function hourOf(ms: number): number {
  return Math.floor(ms / HOUR_MS);
}

/**
 * The database. Vault metadata lives here: the current head per path plus the
 * change history. File contents live in the blob store. The account, membership
 * and counter tables are created here and used by their own services through `db`.
 */
@Injectable()
export class StoreService implements OnModuleDestroy {
  readonly db: DatabaseSync;

  constructor(config: ServerConfig) {
    mkdirSync(config.dataDir, { recursive: true });
    this.db = new DatabaseSync(nodePath.join(config.dataDir, 'vaultsync.db'));
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS vaults (
        name TEXT PRIMARY KEY, epoch TEXT NOT NULL, seq INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS heads (
        vault TEXT NOT NULL, path TEXT NOT NULL, seq INTEGER NOT NULL, hash TEXT,
        size INTEGER NOT NULL, mtime INTEGER NOT NULL, device TEXT NOT NULL,
        PRIMARY KEY (vault, path)
      );
      CREATE INDEX IF NOT EXISTS heads_by_seq ON heads (vault, seq);
      CREATE TABLE IF NOT EXISTS history (
        vault TEXT NOT NULL, seq INTEGER NOT NULL, path TEXT NOT NULL, hash TEXT,
        size INTEGER NOT NULL, mtime INTEGER NOT NULL, device TEXT NOT NULL, ts INTEGER NOT NULL,
        PRIMARY KEY (vault, seq)
      );
    `);
    this.migrate();
  }

  /**
   * Upgrades are additive only (new tables, new nullable columns), so an older
   * release can still open a database that a newer one has written to.
   */
  private migrate(): void {
    const version = (this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    if (version >= 1) return;
    this.transaction(() => {
      this.db.exec(`
        CREATE TABLE users (
          name TEXT PRIMARY KEY, password TEXT NOT NULL,
          admin INTEGER NOT NULL DEFAULT 0, disabled INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL
        );
        CREATE TABLE devices (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user TEXT NOT NULL, name TEXT NOT NULL, platform TEXT, kind TEXT NOT NULL,
          token_hash TEXT, created_at INTEGER NOT NULL, last_seen_at INTEGER,
          expires_at INTEGER, revoked_at INTEGER
        );
        CREATE UNIQUE INDEX devices_by_token ON devices (token_hash) WHERE token_hash IS NOT NULL;
        CREATE UNIQUE INDEX devices_by_name ON devices (user, name) WHERE kind = 'device' AND revoked_at IS NULL;
        CREATE TABLE vault_members (
          vault TEXT NOT NULL, user TEXT NOT NULL, role TEXT NOT NULL,
          PRIMARY KEY (vault, user)
        );
        CREATE INDEX vault_members_by_user ON vault_members (user);
        CREATE TABLE change_counts (
          hour INTEGER NOT NULL, vault TEXT NOT NULL, user TEXT NOT NULL, device_id INTEGER NOT NULL,
          changes INTEGER NOT NULL DEFAULT 0, conflicts INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (hour, vault, user, device_id)
        );
        ALTER TABLE heads ADD COLUMN user TEXT;
        ALTER TABLE history ADD COLUMN user TEXT;
        PRAGMA user_version = 1;
      `);
    });
  }

  /** Run `work` in one write transaction; anything it throws rolls the whole of it back. */
  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /** The vault's identity and latest sequence number, or null when there is no such vault. */
  vault(name: string): { epoch: string; seq: number } | null {
    const row = this.db.prepare('SELECT epoch, seq FROM vaults WHERE name = ?').get(name) as
      | { epoch: string; seq: number }
      | undefined;
    return row ? { epoch: row.epoch, seq: row.seq } : null;
  }

  /** Create an empty vault. Returns false, changing nothing, when the name is taken. */
  createVault(name: string): boolean {
    const result = this.db
      .prepare('INSERT OR IGNORE INTO vaults (name, epoch, seq) VALUES (?, ?, 0)')
      .run(name, randomUUID());
    return Number(result.changes) === 1;
  }

  headsSince(vault: string, since: number): Head[] {
    return this.db
      .prepare('SELECT seq, path, hash, size, mtime, device FROM heads WHERE vault = ? AND seq > ? ORDER BY seq')
      .all(vault, since) as unknown as Head[];
  }

  /** The files a vault holds now, most recently changed first. Deleted paths are not among them. */
  currentFiles(vault: string): Head[] {
    return this.db
      .prepare('SELECT seq, path, hash, size, mtime, device FROM heads WHERE vault = ? AND hash IS NOT NULL ORDER BY mtime DESC, path')
      .all(vault) as unknown as Head[];
  }

  private head(vault: string, path: string): Head | null {
    const row = this.db
      .prepare('SELECT seq, path, hash, size, mtime, device FROM heads WHERE vault = ? AND path = ?')
      .get(vault, path);
    return (row as unknown as Head | undefined) ?? null;
  }

  /** Decide a push and, when it is accepted, record it. The vault must exist. */
  push(
    vault: string,
    author: Author,
    change: { path: string; parent: Hash | null; hash: Hash | null; size: number; mtime: number },
  ): PushResult {
    return this.transaction((): PushResult => {
      const head = this.head(vault, change.path);
      const current = head?.hash ?? null;
      const latest = this.vault(vault)?.seq ?? 0;
      if (current === change.hash) {
        // Already there (e.g. a retry after a lost ack): succeed without a new change.
        return { ok: true, seq: head?.seq ?? latest, change: null };
      }
      const now = Date.now();
      if (current !== change.parent) {
        this.count(now, vault, author, 'conflicts');
        return { ok: false, head };
      }
      const seq = latest + 1;
      const next: Head = {
        seq,
        path: change.path,
        hash: change.hash,
        size: change.size,
        mtime: change.mtime,
        device: author.device,
      };
      this.db.prepare('UPDATE vaults SET seq = ? WHERE name = ?').run(seq, vault);
      this.db
        .prepare(
          `INSERT INTO heads (vault, path, seq, hash, size, mtime, device, user) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (vault, path) DO UPDATE SET
             seq = excluded.seq, hash = excluded.hash, size = excluded.size,
             mtime = excluded.mtime, device = excluded.device, user = excluded.user`,
        )
        .run(vault, next.path, seq, next.hash, next.size, next.mtime, author.device, author.user);
      this.db
        .prepare(
          'INSERT INTO history (vault, seq, path, hash, size, mtime, device, ts, user) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(vault, seq, next.path, next.hash, next.size, next.mtime, author.device, now, author.user);
      this.count(now, vault, author, 'changes');
      return { ok: true, seq, change: next };
    });
  }

  /** Counters are kept apart from the history, which compaction thins out. */
  private count(now: number, vault: string, author: Author, column: 'changes' | 'conflicts'): void {
    this.db
      .prepare(
        `INSERT INTO change_counts (hour, vault, user, device_id, ${column}) VALUES (?, ?, ?, ?, 1)
         ON CONFLICT (hour, vault, user, device_id) DO UPDATE SET ${column} = ${column} + 1`,
      )
      .run(hourOf(now), vault, author.user, author.deviceId);
  }

  /**
   * Drop short-lived intermediate versions: history rows older than `before`
   * that were replaced by a newer version of the same path within `stableMs`.
   * The latest version of every path is always kept.
   */
  thinHistory(before: number, stableMs: number): number {
    const result = this.db
      .prepare(
        `DELETE FROM history WHERE (vault, seq) IN (
           SELECT vault, seq FROM (
             SELECT vault, seq, ts,
                    LEAD(ts) OVER (PARTITION BY vault, path ORDER BY seq) AS next_ts
             FROM history
           ) WHERE next_ts IS NOT NULL AND ts < ? AND next_ts - ts < ?
         )`,
      )
      .run(before, stableMs);
    return Number(result.changes);
  }

  vaultNames(): string[] {
    return (this.db.prepare('SELECT name FROM vaults ORDER BY name').all() as { name: string }[]).map((r) => r.name);
  }

  /** Every content hash still needed by a vault: its heads and its remaining history. */
  referencedHashes(vault: string): Set<string> {
    const rows = this.db
      .prepare(
        `SELECT hash FROM heads WHERE vault = ? AND hash IS NOT NULL
         UNION SELECT hash FROM history WHERE vault = ? AND hash IS NOT NULL`,
      )
      .all(vault, vault) as { hash: string }[];
    return new Set(rows.map((r) => r.hash));
  }

  onModuleDestroy(): void {
    this.db.close();
  }
}
