import { Injectable } from '@nestjs/common';
import { StoreService, hourOf } from '../storage/store.service.ts';

export interface Counts {
  changes: number;
  conflicts: number;
}

/** A time range in milliseconds. Counters are kept per hour, so a range covers whole hours. */
export interface Range {
  from: number;
  to: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The range a request asked for, or the last 24 hours. */
export function parseRange(from: unknown, to: unknown, now = Date.now()): Range {
  const end = Number(to);
  const start = Number(from);
  const range = { from: Number.isFinite(start) && from !== undefined && from !== '' ? start : now - DAY_MS, to: now };
  if (Number.isFinite(end) && to !== undefined && to !== '') range.to = end;
  return range;
}

export function lastDay(now = Date.now()): Range {
  return { from: now - DAY_MS, to: now };
}

/** Reads the change and conflict counters that the store writes with every push. */
@Injectable()
export class StatsService {
  constructor(private readonly store: StoreService) {}

  totals(range: Range): Counts {
    return this.one('', [], range);
  }

  /** Per user and, within each user, per device name. Busiest first. */
  byUserAndDevice(range: Range): { user: string; device: string; changes: number; conflicts: number }[] {
    return this.grouped('c.user AS user, d.name AS device', 'c.user, d.name', '', [], range) as never;
  }

  byUser(range: Range): ({ user: string } & Counts)[] {
    return this.grouped('c.user AS user', 'c.user', '', [], range) as never;
  }

  /** How much each connected or known device changed, by device id. */
  byDeviceId(range: Range): Map<number, Counts> {
    const rows = this.grouped('c.device_id AS id', 'c.device_id', '', [], range) as unknown as ({ id: number } & Counts)[];
    return new Map(rows.map((r) => [r.id, { changes: r.changes, conflicts: r.conflicts }]));
  }

  devicesOf(user: string, range: Range): ({ device: string } & Counts)[] {
    return this.grouped('d.name AS device', 'd.name', 'AND c.user = ?', [user], range) as never;
  }

  vaultsOf(user: string, range: Range): ({ vault: string } & Counts)[] {
    return this.grouped('c.vault AS vault', 'c.vault', 'AND c.user = ?', [user], range) as never;
  }

  private one(where: string, params: (string | number)[], range: Range): Counts {
    const row = this.store.db
      .prepare(
        `SELECT COALESCE(SUM(c.changes), 0) AS changes, COALESCE(SUM(c.conflicts), 0) AS conflicts
         FROM change_counts c WHERE c.hour >= ? AND c.hour <= ? ${where}`,
      )
      .get(hourOf(range.from), hourOf(range.to), ...params) as unknown as Counts;
    return { changes: row.changes, conflicts: row.conflicts };
  }

  private grouped(select: string, group: string, where: string, params: (string | number)[], range: Range): unknown[] {
    return this.store.db
      .prepare(
        `SELECT ${select}, SUM(c.changes) AS changes, SUM(c.conflicts) AS conflicts
         FROM change_counts c JOIN devices d ON d.id = c.device_id
         WHERE c.hour >= ? AND c.hour <= ? ${where}
         GROUP BY ${group} ORDER BY changes DESC, ${group}`,
      )
      .all(hourOf(range.from), hourOf(range.to), ...params);
  }
}
