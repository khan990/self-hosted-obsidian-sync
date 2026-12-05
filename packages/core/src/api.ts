// HTTP client for signing in and choosing a vault, shared by the plugin, the
// headless client and the tests. Sync itself goes over the WebSocket (engine.ts).

import type { Role } from './protocol.ts';

export interface Session {
  token: string;
  user: { name: string; admin: boolean };
  device: string;
}

export interface VaultInfo {
  name: string;
  role: Role;
  files: number;
  bytes: number;
  /** Milliseconds since the epoch, or null when the vault has never been changed. */
  lastChangeAt: number | null;
}

export type ApiErrorKind =
  /** Wrong username or password, or a token that is no longer valid. */
  | 'unauthorized'
  /** The signed-in user may not do this. */
  | 'forbidden'
  /** The endpoint does not exist: the server is older than this client. */
  | 'not-found'
  /** The name is already taken. */
  | 'conflict'
  /** Too many failed sign-ins; wait before trying again. */
  | 'throttled'
  /** The server refused the request as malformed. */
  | 'bad-request'
  /** The server could not be reached at all. */
  | 'network'
  | 'server';

export class ApiError extends Error {
  kind: ApiErrorKind;
  status: number;

  constructor(kind: ApiErrorKind, status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
  }
}

const KINDS: Record<number, ApiErrorKind> = {
  400: 'bad-request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not-found',
  409: 'conflict',
  429: 'throttled',
};

function base(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

async function call<T>(url: string, method: string, path: string, token: string | null, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(base(url) + path, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    throw new ApiError('network', 0, err instanceof Error ? err.message : String(err));
  }
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { message?: unknown };
      if (typeof data.message === 'string') message = data.message;
    } catch {
      // not a JSON error body
    }
    throw new ApiError(KINDS[res.status] ?? 'server', res.status, message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** True when a VaultSync server answers at this address. */
export async function reachable(url: string): Promise<boolean> {
  try {
    const res = await fetch(base(url) + '/health');
    return res.ok && (await res.text()).trim() === 'ok';
  } catch {
    return false;
  }
}

/** Exchange a username and password for a token bound to this device. The password is not kept. */
export function login(
  url: string,
  credentials: { username: string; password: string; device: string; platform?: string; kind?: 'web' | 'editor' },
): Promise<Session> {
  return call<Session>(url, 'POST', '/api/auth/login', null, credentials);
}

/** Ask the server to stop accepting this token. */
export function logout(url: string, token: string): Promise<void> {
  return call<void>(url, 'POST', '/api/auth/logout', token);
}

export function me(url: string, token: string): Promise<{ name: string; admin: boolean; device: string }> {
  return call(url, 'GET', '/api/me', token);
}

/** The vaults this user can sync. */
export function listVaults(url: string, token: string): Promise<VaultInfo[]> {
  return call<VaultInfo[]>(url, 'GET', '/api/vaults', token);
}

/** Create a vault owned by the signed-in user. */
export function createVault(url: string, token: string, name: string): Promise<{ name: string; role: Role }> {
  return call(url, 'POST', '/api/vaults', token, { name });
}

export interface VaultClient {
  device: string;
  user: string;
  platform: string | null;
  joinedAt: number;
}

/** The devices connected to a vault right now. For members of the vault. */
export function vaultClients(url: string, token: string, vault: string): Promise<VaultClient[]> {
  return call<VaultClient[]>(url, 'GET', `/api/vaults/${encodeURIComponent(vault)}/clients`, token);
}

export interface SearchResult {
  path: string;
  mtime: number;
  /** About 80 characters around the first match. */
  snippet: string;
}

/** Notes of the vault whose text contains `query` (2 to 100 characters), most recently changed first. */
export function searchVault(
  url: string,
  token: string,
  vault: string,
  query: string,
): Promise<{ results: SearchResult[]; truncated: boolean }> {
  return call(url, 'GET', `/api/vaults/${encodeURIComponent(vault)}/search?q=${encodeURIComponent(query)}`, token);
}
