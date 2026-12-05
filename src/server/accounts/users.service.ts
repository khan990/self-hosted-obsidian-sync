import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { StoreService } from '../storage/store.service.ts';
import { PasswordService } from './password.service.ts';

export interface User {
  name: string;
  admin: boolean;
  disabled: boolean;
  createdAt: number;
}

interface UserRow {
  name: string;
  password: string;
  admin: number;
  disabled: number;
  created_at: number;
}

export const USER_RE = /^[a-z0-9_-]{1,32}$/;
export const MIN_PASSWORD_LENGTH = 8;

/** User names are compared after lowercasing, so `Mira` and `mira` are the same account. */
export function normalizeUserName(name: unknown): string {
  return typeof name === 'string' ? name.trim().toLowerCase() : '';
}

function toUser(row: UserRow): User {
  return { name: row.name, admin: row.admin === 1, disabled: row.disabled === 1, createdAt: row.created_at };
}

@Injectable()
export class UsersService {
  constructor(
    private readonly store: StoreService,
    private readonly passwords: PasswordService,
  ) {}

  count(): number {
    return (this.store.db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
  }

  list(): User[] {
    return (this.store.db.prepare('SELECT * FROM users ORDER BY name').all() as unknown as UserRow[]).map(toUser);
  }

  find(name: string): User | null {
    const row = this.row(name);
    return row ? toUser(row) : null;
  }

  /** The user, or a 404. */
  get(name: string): User {
    const user = this.find(normalizeUserName(name));
    if (!user) throw new NotFoundException('no such user');
    return user;
  }

  /** `also` runs in the same transaction as the insert, and only when the user was created. */
  async create(name: unknown, password: unknown, admin: boolean, also?: () => void): Promise<User> {
    const normalized = normalizeUserName(name);
    if (!USER_RE.test(normalized)) {
      throw new BadRequestException('a user name is 1 to 32 letters, digits, - and _');
    }
    const hash = await this.passwords.hash(this.checkPassword(password));
    this.store.transaction(() => {
      const result = this.store.db
        .prepare('INSERT OR IGNORE INTO users (name, password, admin, disabled, created_at) VALUES (?, ?, ?, 0, ?)')
        .run(normalized, hash, admin ? 1 : 0, Date.now());
      if (Number(result.changes) !== 1) throw new ConflictException('that user name is taken');
      also?.();
    });
    return this.get(normalized);
  }

  /** True when the password belongs to this enabled user. Takes the same time whether or not the user exists. */
  async checkCredentials(name: string, password: string): Promise<User | null> {
    const row = this.row(name);
    if (!row) {
      await this.passwords.verifyNobody(password);
      return null;
    }
    const ok = await this.passwords.verify(password, row.password);
    return ok && row.disabled === 0 ? toUser(row) : null;
  }

  async setPassword(name: string, password: unknown): Promise<void> {
    const hash = await this.passwords.hash(this.checkPassword(password));
    this.store.db.prepare('UPDATE users SET password = ? WHERE name = ?').run(hash, this.get(name).name);
  }

  setAdmin(name: string, admin: boolean): void {
    const user = this.get(name);
    if (!admin) this.keepAnAdministrator(user);
    this.store.db.prepare('UPDATE users SET admin = ? WHERE name = ?').run(admin ? 1 : 0, user.name);
  }

  setDisabled(name: string, disabled: boolean): void {
    const user = this.get(name);
    if (disabled) this.keepAnAdministrator(user);
    this.store.db.prepare('UPDATE users SET disabled = ? WHERE name = ?').run(disabled ? 1 : 0, user.name);
  }

  private row(name: string): UserRow | undefined {
    return this.store.db.prepare('SELECT * FROM users WHERE name = ?').get(name) as unknown as UserRow | undefined;
  }

  private checkPassword(password: unknown): string {
    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
      throw new BadRequestException(`a password is at least ${MIN_PASSWORD_LENGTH} characters`);
    }
    return password;
  }

  /** Refuse a change that would leave the server without an enabled administrator. */
  private keepAnAdministrator(user: User): void {
    if (!user.admin || user.disabled) return;
    const others = this.store.db
      .prepare('SELECT COUNT(*) AS n FROM users WHERE admin = 1 AND disabled = 0 AND name <> ?')
      .get(user.name) as { n: number };
    if (others.n === 0) throw new ConflictException('this is the last administrator');
  }
}
