// The plugin's saved settings and the decisions made from them. Nothing here
// needs Obsidian, so it runs under `node --test`.

import type { Session } from '@vaultsync/core/api';

export interface Settings {
  serverUrl: string;
  /** The device token from signing in. Empty while signed out. The password is never kept. */
  token: string;
  /** The signed-in user. Kept after signing out as the suggestion for the next sign-in. */
  user: string;
  /** The chosen vault. The saved sync state, if any, belongs to this vault on `serverUrl`. */
  vault: string;
  device: string;
  enabled: boolean;
  background: boolean;
}

export const DEFAULTS: Settings = {
  serverUrl: '',
  token: '',
  user: '',
  vault: '',
  device: '',
  enabled: false,
  background: true,
};

/**
 * Settings as saved by any version, brought to the current shape.
 *
 * 0.1 kept the server's shared token and no user name. That token is of no
 * use any more, so such settings mean "signed out": the token is dropped and
 * the server URL, vault name and device name stay as suggestions for sign-in.
 * `changed` tells the caller to save the result.
 */
export function migrateSettings(raw: unknown): { settings: Settings; changed: boolean } {
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const text = (key: keyof Settings): string => (typeof saved[key] === 'string' ? (saved[key] as string).trim() : '');
  const flag = (key: 'enabled' | 'background'): boolean =>
    typeof saved[key] === 'boolean' ? (saved[key] as boolean) : DEFAULTS[key];
  const settings: Settings = {
    serverUrl: text('serverUrl'),
    token: text('token'),
    user: text('user'),
    vault: text('vault'),
    device: text('device'),
    enabled: flag('enabled'),
    background: flag('background'),
  };
  let changed = false;
  if (settings.token && !settings.user) {
    settings.token = '';
    changed = true;
  }
  return { settings, changed };
}

export function isSignedIn(s: Settings): boolean {
  return s.token !== '' && s.user !== '';
}

export function newDeviceName(random: () => number = Math.random): string {
  return `device-${random().toString(36).slice(2, 8).padEnd(6, '0')}`;
}

export function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function sameServer(a: string, b: string): boolean {
  return normalizeUrl(a).toLowerCase() === normalizeUrl(b).toLowerCase();
}

/**
 * The settings after a successful sign-in. A vault name remembered from
 * another server is dropped: the saved sync state does not belong to any
 * vault on this one.
 */
export function applySignIn(s: Settings, url: string, session: Session): Settings {
  return {
    ...s,
    serverUrl: normalizeUrl(url),
    token: session.token,
    user: session.user.name,
    device: session.device,
    vault: s.serverUrl === '' || sameServer(s.serverUrl, url) ? s.vault : '',
  };
}

/** Signing out removes the token and turns sync off. Everything else stays as the next sign-in's suggestion. */
export function applySignOut(s: Settings): Settings {
  return { ...s, token: '', enabled: false };
}

/** True when a saved sync state records a vault this folder has actually synced with. */
export function hasSavedState(state: unknown): boolean {
  if (!state || typeof state !== 'object') return false;
  const s = state as { epoch?: unknown; files?: unknown };
  return typeof s.epoch === 'string' && s.epoch !== '' && typeof s.files === 'object' && s.files !== null;
}

export interface JoinPlan {
  /** The saved sync state is for this copy of the chosen vault: sync resumes from it. */
  resume: boolean;
  /** The saved sync state, if any, belongs to another vault and is removed before joining. */
  discardState: boolean;
  /** Ask the user first: the folder's files will be merged with the vault. */
  confirm: boolean;
}

/**
 * What has to happen before this folder joins `vault`.
 *
 * The folder holds the chosen vault's own copy only when sync state is saved
 * and it was saved for a vault of that name on the server signed in to
 * (`stateVault`; `applySignIn` clears it when the server changes). A vault
 * that was created a moment ago cannot be that copy, whatever its name.
 * In every other case the folder's files are strangers to the vault, and the
 * user is asked before they are merged with it, unless there are none.
 */
export function joinPlan(input: {
  /** Files in the folder that sync would look at. */
  files: number;
  hasState: boolean;
  /** The vault the saved state belongs to; empty when there is none. */
  stateVault: string;
  vault: string;
  /** The vault is being created by this user right now. */
  created?: boolean;
}): JoinPlan {
  const resume = !input.created && input.hasState && input.stateVault !== '' && input.stateVault === input.vault;
  return { resume, discardState: !resume, confirm: !resume && input.files > 0 };
}

/** The platform name sent with sign-in, from Obsidian's `Platform` flags. */
export function platformName(p: {
  isIosApp?: boolean;
  isAndroidApp?: boolean;
  isMacOS?: boolean;
  isWin?: boolean;
  isLinux?: boolean;
  isMobile?: boolean;
}): string {
  if (p.isIosApp) return 'ios';
  if (p.isAndroidApp) return 'android';
  if (p.isMacOS) return 'macos';
  if (p.isWin) return 'windows';
  if (p.isLinux) return 'linux';
  return p.isMobile ? 'mobile' : 'desktop';
}
