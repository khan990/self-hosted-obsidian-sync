import type { IncomingHttpHeaders } from 'node:http';

/** The cookie that holds a workspace session. Read by the verification and sign-out endpoints and by nothing else. */
export const COOKIE = 'vaultsync_workspace';

export const LOGIN_PATH = '/_vaultsync/login';

/**
 * Host-only (no Domain), so it is sent to the workspace origin alone.
 * SameSite=Strict keeps it off every request another site starts, WebSocket handshakes included.
 */
const ATTRIBUTES = 'Path=/; HttpOnly; Secure; SameSite=Strict';

export function sessionCookie(token: string, lifetimeMs: number): string {
  return `${COOKIE}=${token}; Max-Age=${Math.floor(lifetimeMs / 1000)}; ${ATTRIBUTES}`;
}

export function clearedCookie(): string {
  return `${COOKIE}=; Max-Age=0; ${ATTRIBUTES}`;
}

/** The session token in a request's Cookie header, or null. */
export function cookieToken(headers: IncomingHttpHeaders): string | null {
  for (const part of (headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === COOKIE) return part.slice(at + 1).trim() || null;
  }
  return null;
}

/** True when the request names an origin and it is not the workspace origin. A request without one is not from another site's page. */
export function foreignOrigin(headers: IncomingHttpHeaders, workspaceOrigin: string): boolean {
  const origin = headers.origin;
  return origin !== undefined && origin !== workspaceOrigin;
}
