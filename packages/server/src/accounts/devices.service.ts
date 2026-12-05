import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { StoreService } from '../storage/store.service.ts';

/** `workspace` is a browser session for a hosted Obsidian: carried in a cookie, never accepted as a bearer token. */
/** `editor` is a session of the web editor: it expires like `web`, and joins vaults and pushes like `device`. */
export type DeviceKind = 'device' | 'web' | 'workspace' | 'editor';

export interface Device {
  id: number;
  user: string;
  name: string;
  platform: string | null;
  kind: DeviceKind;
  createdAt: number;
  lastSeenAt: number | null;
}

/** Who a valid token belongs to. */
export interface Identity {
  user: string;
  admin: boolean;
  device: Device;
}

interface DeviceRow {
  id: number;
  user: string;
  name: string;
  platform: string | null;
  kind: DeviceKind;
  created_at: number;
  last_seen_at: number | null;
}

/** A dashboard session and a workspace session end by themselves; a device's token lasts until it is revoked. */
const WEB_SESSION_MS = 12 * 60 * 60 * 1000;
export const WORKSPACE_SESSION_MS = 7 * 24 * 60 * 60 * 1000;

export const EDITOR_SESSION_MS = 12 * 60 * 60 * 1000;

const LIFETIME_MS: Record<DeviceKind, number | null> = {
  device: null,
  web: WEB_SESSION_MS,
  workspace: WORKSPACE_SESSION_MS,
  editor: EDITOR_SESSION_MS,
};

const COLUMNS = 'd.id, d.user, d.name, d.platform, d.kind, d.created_at, d.last_seen_at';

function toDevice(row: DeviceRow): Device {
  return {
    id: row.id,
    user: row.user,
    name: row.name,
    platform: row.platform,
    kind: row.kind,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
  };
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Signed-in devices and their tokens. Only the SHA-256 of a token is stored:
 * a presented token is hashed and looked up, so the database never holds
 * anything that could be presented as a token.
 */
@Injectable()
export class DevicesService {
  constructor(private readonly store: StoreService) {}

  /**
   * Issue a token. A device that signs in again under the same name keeps its
   * row and gets a new token; each dashboard session and each workspace session is a row of its own.
   */
  issue(user: string, name: string, platform: string | null, kind: DeviceKind): { token: string; device: Device } {
    const token = randomBytes(32).toString('base64url');
    const hash = hashToken(token);
    const now = Date.now();
    const db = this.store.db;
    const id = this.store.transaction((): number => {
      if (kind === 'device') {
        const existing = db
          .prepare("SELECT id FROM devices WHERE user = ? AND name = ? AND kind = 'device' AND revoked_at IS NULL")
          .get(user, name) as { id: number } | undefined;
        if (existing) {
          db.prepare('UPDATE devices SET token_hash = ?, platform = COALESCE(?, platform) WHERE id = ?').run(
            hash,
            platform,
            existing.id,
          );
          return existing.id;
        }
      }
      const result = db
        .prepare(
          'INSERT INTO devices (user, name, platform, kind, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .run(user, name, platform, kind, hash, now, LIFETIME_MS[kind] === null ? null : now + LIFETIME_MS[kind]);
      return Number(result.lastInsertRowid);
    });
    return { token, device: this.get(id)! };
  }

  /**
   * The user and device a token belongs to, or null when it is unknown, revoked, expired or its user is disabled.
   * A workspace session is not a token in this sense: it opens a hosted Obsidian and nothing else.
   */
  resolve(token: unknown): Identity | null {
    return this.lookup(token, false);
  }

  /** The user behind a workspace session cookie, under the same conditions. No other kind of token is accepted. */
  resolveWorkspace(token: unknown): Identity | null {
    return this.lookup(token, true);
  }

  private lookup(token: unknown, workspace: boolean): Identity | null {
    if (typeof token !== 'string' || token.length === 0 || token.length > 256) return null;
    const row = this.store.db
      .prepare(
        `SELECT ${COLUMNS}, u.admin FROM devices d JOIN users u ON u.name = d.user
         WHERE d.token_hash = ? AND d.revoked_at IS NULL AND u.disabled = 0
           AND d.kind ${workspace ? '=' : '<>'} 'workspace'
           AND (d.expires_at IS NULL OR d.expires_at > ?)`,
      )
      .get(hashToken(token), Date.now()) as unknown as (DeviceRow & { admin: number }) | undefined;
    return row ? { user: row.user, admin: row.admin === 1, device: toDevice(row) } : null;
  }

  get(id: number): Device | null {
    const row = this.store.db.prepare(`SELECT ${COLUMNS} FROM devices d WHERE d.id = ?`).get(id) as unknown as
      | DeviceRow
      | undefined;
    return row ? toDevice(row) : null;
  }

  /** Devices that can still sign in to sync: not revoked, and not dashboard sessions. */
  known(user?: string): Device[] {
    const rows = this.store.db
      .prepare(
        `SELECT ${COLUMNS} FROM devices d
         WHERE d.kind = 'device' AND d.revoked_at IS NULL AND (? IS NULL OR d.user = ?)
         ORDER BY d.user, d.name`,
      )
      .all(user ?? null, user ?? null) as unknown as DeviceRow[];
    return rows.map(toDevice);
  }

  /** Returns false when there was no such unrevoked device. The row stays, so counters keep their device. */
  revoke(id: number): boolean {
    const result = this.store.db
      .prepare('UPDATE devices SET revoked_at = ?, token_hash = NULL WHERE id = ? AND revoked_at IS NULL')
      .run(Date.now(), id);
    return Number(result.changes) === 1;
  }

  revokeAllOf(user: string): void {
    this.store.db
      .prepare('UPDATE devices SET revoked_at = ?, token_hash = NULL WHERE user = ? AND revoked_at IS NULL')
      .run(Date.now(), user);
  }

  /** Record that the device is, or just was, connected. */
  seen(id: number): void {
    // Connections are also closed by a shutdown, after the database.
    if (!this.store.db.isOpen) return;
    this.store.db.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?').run(Date.now(), id);
  }

  /** Set the expiry of a token, so tests need not wait twelve hours. */
  expireAt(id: number, when: number): void {
    this.store.db.prepare('UPDATE devices SET expires_at = ? WHERE id = ?').run(when, id);
  }
}
