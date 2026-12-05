import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import * as nodePath from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Injectable } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import type { Hash, Head } from '../../core/protocol.ts';
import { ServerConfig } from '../config/server-config.ts';

export type PushResult =
  | { ok: true; seq: number; change: Head | null } // change is null when the push was a no-op
  | { ok: false; head: Head | null };

/** Vault metadata: current head per path plus the full change history. File contents live in the blob store. */
@Injectable()
export class StoreService implements OnModuleDestroy {
  private db: DatabaseSync;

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
  }

  openVault(name: string): { epoch: string; seq: number } {
    this.db
      .prepare('INSERT OR IGNORE INTO vaults (name, epoch, seq) VALUES (?, ?, 0)')
      .run(name, randomUUID());
    const row = this.db.prepare('SELECT epoch, seq FROM vaults WHERE name = ?').get(name) as {
      epoch: string;
      seq: number;
    };
    return { epoch: row.epoch, seq: row.seq };
  }

  headsSince(vault: string, since: number): Head[] {
    return this.db
      .prepare('SELECT seq, path, hash, size, mtime, device FROM heads WHERE vault = ? AND seq > ? ORDER BY seq')
      .all(vault, since) as unknown as Head[];
  }

  private head(vault: string, path: string): Head | null {
    const row = this.db
      .prepare('SELECT seq, path, hash, size, mtime, device FROM heads WHERE vault = ? AND path = ?')
      .get(vault, path);
    return (row as unknown as Head | undefined) ?? null;
  }

  push(
    vault: string,
    device: string,
    change: { path: string; parent: Hash | null; hash: Hash | null; size: number; mtime: number },
  ): PushResult {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const head = this.head(vault, change.path);
      const current = head?.hash ?? null;
      let result: PushResult;
      if (current === change.hash) {
        // Already there (e.g. a retry after a lost ack): succeed without a new change.
        result = { ok: true, seq: head?.seq ?? this.openVault(vault).seq, change: null };
      } else if (current !== change.parent) {
        result = { ok: false, head };
      } else {
        const seq = this.openVault(vault).seq + 1;
        const next: Head = {
          seq,
          path: change.path,
          hash: change.hash,
          size: change.size,
          mtime: change.mtime,
          device,
        };
        this.db.prepare('UPDATE vaults SET seq = ? WHERE name = ?').run(seq, vault);
        this.db
          .prepare(
            `INSERT INTO heads (vault, path, seq, hash, size, mtime, device) VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (vault, path) DO UPDATE SET
               seq = excluded.seq, hash = excluded.hash, size = excluded.size,
               mtime = excluded.mtime, device = excluded.device`,
          )
          .run(vault, next.path, seq, next.hash, next.size, next.mtime, device);
        this.db
          .prepare(
            'INSERT INTO history (vault, seq, path, hash, size, mtime, device, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .run(vault, seq, next.path, next.hash, next.size, next.mtime, device, Date.now());
        result = { ok: true, seq, change: next };
      }
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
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
    return (this.db.prepare('SELECT name FROM vaults').all() as { name: string }[]).map((r) => r.name);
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
