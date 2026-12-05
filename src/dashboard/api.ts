// The dashboard's view of the server's HTTP API. Every call goes to the origin the page came from.

export type Role = 'owner' | 'editor' | 'reader';
export const ROLES: Role[] = ['owner', 'editor', 'reader'];

export interface Counts {
  changes: number;
  conflicts: number;
}

export interface Overview extends Counts {
  range: { from: number; to: number };
  clients: { connected: number; known: number };
  vaults: { total: number; active: number; bytes: number };
  byUser: ({ user: string; devices: ({ device: string } & Counts)[] } & Counts)[];
}

export interface ConnectedClient extends Counts {
  deviceId: number;
  device: string;
  platform: string | null;
  user: string;
  vault: string;
  joinedAt: number;
}

export interface OfflineDevice {
  deviceId: number;
  device: string;
  platform: string | null;
  user: string;
  lastSeenAt: number | null;
}

export interface Clients {
  connected: ConnectedClient[];
  offline: OfflineDevice[];
}

export interface UserRow {
  name: string;
  admin: boolean;
  disabled: boolean;
  createdAt: number;
  devices: number;
  /** Changes in the last 24 hours. */
  changes: number;
}

export interface UserDetail {
  name: string;
  admin: boolean;
  disabled: boolean;
  createdAt: number;
  devices: { id: number; name: string; platform: string | null; lastSeenAt: number | null; online: boolean }[];
  vaults: { vault: string; role: Role }[];
  byDevice: ({ device: string } & Counts)[];
  byVault: ({ vault: string } & Counts)[];
}

export interface VaultRow {
  name: string;
  files: number;
  bytes: number;
  lastChangeAt: number | null;
  members: { user: string; role: Role }[];
  clients: number;
}

export interface Account {
  name: string;
  admin: boolean;
}

/** A request the server answered with an error. `message` is the server's own reason. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** What to show for a failed request. */
export function reason(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'The server could not be reached.';
}

const TOKEN_KEY = 'vaultsync.dashboard.token';

// The token lives for the browser tab only: sessionStorage is not shared with new tabs.
export const tokenStore = {
  get(): string | null {
    try {
      return sessionStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set(token: string | null): void {
    try {
      if (token === null) sessionStorage.removeItem(TOKEN_KEY);
      else sessionStorage.setItem(TOKEN_KEY, token);
    } catch {
      // Storage is unavailable: the session then lasts until the page is reloaded.
    }
  },
};

let token: string | null = tokenStore.get();
let onUnauthorized: () => void = () => {};
let onForbidden: () => void = () => {};

export function setToken(next: string | null): void {
  token = next;
  tokenStore.set(next);
}

export function hasToken(): boolean {
  return token !== null;
}

/** The session is told when the server no longer accepts the token (401) or the account (403). */
export function onRefused(handlers: { unauthorized: () => void; forbidden: () => void }): void {
  onUnauthorized = handlers.unauthorized;
  onForbidden = handlers.forbidden;
}

async function errorOf(res: Response): Promise<ApiError> {
  let message = '';
  try {
    const body: unknown = await res.json();
    const text = (body as { message?: unknown } | null)?.message;
    if (typeof text === 'string') message = text;
    else if (Array.isArray(text)) message = text.join(', ');
  } catch {
    // not JSON
  }
  return new ApiError(res.status, message || `The server answered ${res.status}.`);
}

function sentence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  const capital = trimmed[0].toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capital) ? capital : `${capital}.`;
}

async function send<T>(method: string, path: string, body?: unknown, auth = true): Promise<T> {
  const sentWith = token;
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      ...(auth && sentWith ? { Authorization: `Bearer ${sentWith}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
  if (!res.ok) {
    const error = await errorOf(res);
    // Only a refusal of the current session counts: a wrong password at sign-in is not one,
    // and neither is the late answer to a request sent before signing out.
    if (auth && sentWith === token) {
      if (res.status === 401) onUnauthorized();
      else if (res.status === 403 && path.startsWith('/admin')) onForbidden();
    }
    throw new ApiError(error.status, sentence(error.message));
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

const enc = encodeURIComponent;

function rangeQuery(range: { from: number; to: number }): string {
  return `?from=${range.from}&to=${range.to}`;
}

export const api = {
  login: (username: string, password: string) =>
    send<{ token: string; user: Account; device: string }>(
      'POST',
      '/auth/login',
      { username, password, device: 'dashboard', platform: 'web', kind: 'web' },
      false,
    ),
  logout: () => send<void>('POST', '/auth/logout'),
  me: () => send<Account & { device: string }>('GET', '/me'),

  overview: (range: { from: number; to: number }) => send<Overview>('GET', `/admin/overview${rangeQuery(range)}`),
  clients: () => send<Clients>('GET', '/admin/clients'),

  users: () => send<UserRow[]>('GET', '/admin/users'),
  createUser: (body: { name: string; password: string; admin: boolean }) => send<Account>('POST', '/admin/users', body),
  user: (name: string, range: { from: number; to: number }) =>
    send<UserDetail>('GET', `/admin/users/${enc(name)}${rangeQuery(range)}`),
  updateUser: (name: string, body: { password?: string; admin?: boolean; disabled?: boolean }) =>
    send<Account>('PATCH', `/admin/users/${enc(name)}`, body),
  revokeDevice: (id: number) => send<void>('DELETE', `/admin/devices/${id}`),

  vaults: () => send<VaultRow[]>('GET', '/admin/vaults'),
  createVault: (name: string) => send<{ name: string; role: Role }>('POST', '/vaults', { name }),
  setMember: (vault: string, user: string, role: Role) =>
    send<void>('PUT', `/admin/vaults/${enc(vault)}/members/${enc(user)}`, { role }),
  removeMember: (vault: string, user: string) => send<void>('DELETE', `/admin/vaults/${enc(vault)}/members/${enc(user)}`),

  /** Needs no token. */
  async healthy(): Promise<boolean> {
    const res = await fetch('/health', { cache: 'no-store' });
    return res.ok;
  },
};
