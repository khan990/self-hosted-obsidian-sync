// Everything the plugin says: labels, messages and the formatting of sizes
// and times. Nothing here needs Obsidian, so it runs under `node --test`.

import type { ApiErrorKind, VaultInfo } from '@vaultsync/core/api';
import type { Status } from '@vaultsync/core/engine';
import type { Role } from '@vaultsync/core/protocol';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes) || 0)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const shown = value < 10 ? String(Math.round(value * 10) / 10) : String(Math.round(value));
  return `${shown} ${units[unit]}`;
}

export function plural(n: number, one: string, many: string = `${one}s`): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
}

/** When a vault last changed, relative to `now` (both in milliseconds since the epoch). */
export function formatLastChange(at: number | null, now: number): string {
  if (at === null) return 'no changes yet';
  const minutes = Math.floor(Math.max(0, now - at) / 60_000);
  if (minutes < 1) return 'changed just now';
  if (minutes < 60) return `changed ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `changed ${plural(hours, 'hour')} ago`;
  return `changed ${plural(Math.floor(hours / 24), 'day')} ago`;
}

/** The line under a vault's name in the list, e.g. `864 files · 740 MB · changed 2 min ago`. */
export function vaultMeta(vault: Pick<VaultInfo, 'files' | 'bytes' | 'lastChangeAt'>, now: number): string {
  return `${plural(vault.files, 'file')} · ${formatBytes(vault.bytes)} · ${formatLastChange(vault.lastChangeAt, now)}`;
}

export function roleLabel(role: Role): string {
  return role === 'owner' ? 'Owner' : role === 'editor' ? 'Editor' : 'Read only';
}

/** The status bar text. */
export function statusText(status: Status, opts: { signedIn: boolean; readOnly: boolean }): string {
  const labels: Record<Status, string> = {
    offline: 'offline',
    connecting: 'connecting…',
    syncing: 'syncing…',
    idle: 'synced',
    error: 'error',
    stopped: 'off',
  };
  if (!opts.signedIn) return `Sync: ${status === 'error' ? 'error' : 'off'} (sign in)`;
  const running = status !== 'error' && status !== 'stopped';
  return `Sync: ${labels[status]}${opts.readOnly && running ? ' (read only)' : ''}`;
}

/** The status as a sentence, for the settings tab. */
export function statusSentence(status: Status, detail: string | undefined, readOnly: boolean): string {
  const suffix = readOnly ? ' This vault is read only for you: your changes here are not sent.' : '';
  switch (status) {
    case 'idle':
      return `Everything is up to date.${suffix}`;
    case 'syncing':
      return `Syncing…${suffix}`;
    case 'connecting':
      return 'Connecting to the server…';
    case 'offline':
      return `Offline${detail ? ` (${detail})` : ''}. Trying again shortly.`;
    case 'error':
      return `Sync has stopped${detail ? `: ${detail}` : '.'}`;
    case 'stopped':
      return 'Sync is off.';
  }
}

/** True when the server refused the device token itself (revoked, expired or unknown). */
export function isTokenRejected(detail: string | undefined): boolean {
  return /invalid token/i.test(detail ?? '');
}

export function isVaultRefused(detail: string | undefined): boolean {
  return /no access to vault/i.test(detail ?? '');
}

/** Why a sign-in failed, for the person who typed it. */
export function signInMessage(kind: ApiErrorKind, message: string): string {
  switch (kind) {
    case 'unauthorized':
      return 'Wrong username or password.';
    case 'not-found':
      return 'This server is older than the plugin. Upgrade the server to 0.2.';
    case 'throttled':
      return 'Too many failed attempts. Wait a few minutes before trying again.';
    case 'network':
      return 'The server could not be reached. Check the address and your connection.';
    default:
      return `Sign-in failed: ${message}`;
  }
}

/** Why a vault could not be created. */
export function createVaultMessage(kind: ApiErrorKind, message: string): string {
  switch (kind) {
    case 'conflict':
      return 'That name is taken. Try another.';
    case 'bad-request':
      return VAULT_NAME_RULE;
    case 'unauthorized':
      return 'This device is no longer signed in. Sign in again.';
    case 'network':
      return 'The server could not be reached. Try again.';
    default:
      return `The vault could not be created: ${message}`;
  }
}

export const VAULT_NAME_RULE = 'A vault name is 1 to 64 letters, digits, - and _.';

/** Asked before a folder that has files joins a vault it has no sync state for. */
export function joinConfirmText(files: number, vault: string): string {
  return (
    `This folder has ${plural(files, 'file')}. ${files === 1 ? 'It' : 'They'} will be merged with the vault "${vault}": ` +
    'files that exist on only one side are copied to the other, and files that exist on both are combined, ' +
    'keeping both versions where they cannot be. Nothing will be deleted.'
  );
}

export function percent(done: number, total: number): number {
  if (total <= 0) return 100;
  return Math.max(0, Math.min(100, Math.floor((done / total) * 100)));
}

/** The host part of a server address, for display. */
export function hostOf(url: string): string {
  return url.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}
