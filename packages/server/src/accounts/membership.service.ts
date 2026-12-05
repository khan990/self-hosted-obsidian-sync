import { ConflictException, Injectable } from '@nestjs/common';
import type { Role } from '@vaultsync/core/protocol';
import { StoreService } from '../storage/store.service.ts';

export const ROLES: readonly Role[] = ['owner', 'editor', 'reader'];

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export function canWrite(role: Role): boolean {
  return role !== 'reader';
}

export interface VaultSummary {
  name: string;
  files: number;
  bytes: number;
  lastChangeAt: number | null;
}

const SUMMARY = `
  v.name AS name,
  (SELECT COUNT(*) FROM heads h WHERE h.vault = v.name AND h.hash IS NOT NULL) AS files,
  (SELECT COALESCE(SUM(h.size), 0) FROM heads h WHERE h.vault = v.name AND h.hash IS NOT NULL) AS bytes,
  (SELECT MAX(x.ts) FROM history x WHERE x.vault = v.name) AS lastChangeAt`;

/** Which users may use which vaults, and as what. */
@Injectable()
export class MembershipService {
  constructor(private readonly store: StoreService) {}

  /** The user's role in the vault, or null when they are not a member (or there is no such vault). */
  role(vault: string, user: string): Role | null {
    const row = this.store.db
      .prepare('SELECT role FROM vault_members WHERE vault = ? AND user = ?')
      .get(vault, user) as { role: Role } | undefined;
    return row?.role ?? null;
  }

  /** Create a vault owned by `user`. Returns false, changing nothing, when the name is taken. */
  createVault(vault: string, user: string): boolean {
    return this.store.transaction(() => {
      if (!this.store.createVault(vault)) return false;
      this.store.db.prepare("INSERT INTO vault_members (vault, user, role) VALUES (?, ?, 'owner')").run(vault, user);
      return true;
    });
  }

  /** The vaults a user can sync, with their role in each. */
  vaultsOf(user: string): (VaultSummary & { role: Role })[] {
    return this.store.db
      .prepare(
        `SELECT ${SUMMARY}, m.role AS role FROM vault_members m JOIN vaults v ON v.name = m.vault
         WHERE m.user = ? ORDER BY v.name`,
      )
      .all(user) as unknown as (VaultSummary & { role: Role })[];
  }

  allVaults(): VaultSummary[] {
    return this.store.db.prepare(`SELECT ${SUMMARY} FROM vaults v ORDER BY v.name`).all() as unknown as VaultSummary[];
  }

  members(vault: string): { user: string; role: Role }[] {
    return this.store.db
      .prepare('SELECT user, role FROM vault_members WHERE vault = ? ORDER BY user')
      .all(vault) as unknown as { user: string; role: Role }[];
  }

  set(vault: string, user: string, role: Role): void {
    this.store.transaction(() => {
      if (role !== 'owner') this.keepAnOwner(vault, user);
      this.store.db
        .prepare(
          `INSERT INTO vault_members (vault, user, role) VALUES (?, ?, ?)
           ON CONFLICT (vault, user) DO UPDATE SET role = excluded.role`,
        )
        .run(vault, user, role);
    });
  }

  /** Returns false when the user was not a member. */
  remove(vault: string, user: string): boolean {
    return this.store.transaction(() => {
      this.keepAnOwner(vault, user);
      const result = this.store.db.prepare('DELETE FROM vault_members WHERE vault = ? AND user = ?').run(vault, user);
      return Number(result.changes) === 1;
    });
  }

  /** Give every vault that has no members to `user`, so an upgrade leaves no vault unreachable. */
  adoptOrphans(user: string): void {
    this.store.db
      .prepare(
        `INSERT INTO vault_members (vault, user, role)
         SELECT name, ?, 'owner' FROM vaults WHERE name NOT IN (SELECT vault FROM vault_members)`,
      )
      .run(user);
  }

  /** Refuse a change that would leave the vault without an owner. */
  private keepAnOwner(vault: string, user: string): void {
    if (this.role(vault, user) !== 'owner') return;
    const others = this.store.db
      .prepare("SELECT COUNT(*) AS n FROM vault_members WHERE vault = ? AND role = 'owner' AND user <> ?")
      .get(vault, user) as { n: number };
    if (others.n === 0) throw new ConflictException('this is the last owner of the vault');
  }
}
