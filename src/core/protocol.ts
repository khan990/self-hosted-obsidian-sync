// Wire protocol shared by server and clients.
//
// The server keeps, per vault, one "head" per path: the hash of the file's
// current content (null = deleted) and the sequence number of the change that
// produced it. A client may replace a head only if it names the current hash
// as `parent`; otherwise the push is rejected and the client must merge.

export type Hash = string; // lowercase hex sha-256

export interface Head {
  seq: number;
  path: string;
  hash: Hash | null;
  size: number;
  mtime: number;
  device: string;
  /** Base64 content, attached to live changes for small files so receivers need no download. */
  data?: string;
}

/** What a user may do in a vault. A reader receives changes but cannot push or upload. */
export type Role = 'owner' | 'editor' | 'reader';

export type ClientMsg =
  /** `token` is the device token from signing in. The server takes the device's name from it and ignores `device`. */
  | { t: 'hello'; token: string; vault: string; device: string; epoch: string | null; since: number }
  | {
      t: 'push';
      id: number;
      path: string;
      parent: Hash | null;
      hash: Hash | null;
      size: number;
      mtime: number;
      /** Base64 content for small files, replacing the separate blob upload. */
      data?: string;
    }
  | { t: 'ping' };

export type ServerMsg =
  | { t: 'welcome'; epoch: string; seq: number; changes: Head[]; role?: Role }
  | { t: 'change'; change: Head }
  | { t: 'ack'; id: number; seq: number }
  | { t: 'reject'; id: number; reason: 'conflict' | 'missing-blob' | 'bad-request' | 'read-only'; head?: Head | null }
  | { t: 'pong' }
  | { t: 'error'; message: string };

/** Files up to this size travel inside the WebSocket messages themselves. */
export const INLINE_MAX_BYTES = 64 * 1024;

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export const HASH_RE = /^[0-9a-f]{64}$/;
export const VAULT_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** A vault-relative path that can never escape the vault root. */
export function validPath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length === 0 || path.length > 1024) return false;
  if (path.includes('\\') || path.includes('\0') || path.startsWith('/')) return false;
  return path.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}
