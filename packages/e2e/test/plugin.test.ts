// The parts of the plugin that do not need Obsidian: settings and their
// migration, the decision to ask before joining a vault, what the plugin
// says, and today's counts (the last one against a real server).

import assert from 'node:assert/strict';
import { promises as fsp } from 'node:fs';
import * as nodePath from 'node:path';
import { after, before, test } from 'node:test';
import { SyncEngine } from '@vaultsync/core/engine';
import { JsonStateStore, NodeFS } from '@vaultsync/core/nodefs';
import { ActivityTracker, addCounts, countsFor, countsText, dayKey } from '@vaultsync/obsidian-plugin/activity';
import {
  applySignIn,
  applySignOut,
  hasSavedState,
  isSignedIn,
  joinPlan,
  migrateSettings,
  newDeviceName,
  platformName,
} from '@vaultsync/obsidian-plugin/settings';
import type { Settings } from '@vaultsync/obsidian-plugin/settings';
import { BackgroundTimers } from '@vaultsync/obsidian-plugin/timers';
import type { TimerWorker } from '@vaultsync/obsidian-plugin/timers';
import {
  createVaultMessage,
  formatBytes,
  formatLastChange,
  hostOf,
  isTokenRejected,
  joinConfirmText,
  percent,
  roleLabel,
  signInMessage,
  statusText,
  vaultMeta,
} from '@vaultsync/obsidian-plugin/text';
import { createHarness, waitFor } from './helpers.ts';
import type { Harness } from './helpers.ts';

let h: Harness;
let url: string;

before(async () => {
  h = await createHarness();
  ({ url } = await h.startServer('server'));
});

after(() => h.cleanup());

const SIGNED_IN: Settings = {
  serverUrl: 'https://sync.example.com',
  token: 'device-token',
  user: 'mira',
  vault: 'research',
  device: 'mira-macbook',
  enabled: true,
  background: true,
};

// ---------------------------------------------------------------- settings

test('a first install is signed out, with sync off and background sync on', () => {
  const { settings, changed } = migrateSettings(null);
  assert.deepEqual(settings, { serverUrl: '', token: '', user: '', vault: '', device: '', enabled: false, background: true });
  assert.equal(changed, false);
  assert.equal(isSignedIn(settings), false);
  assert.match(newDeviceName(), /^device-[a-z0-9]{6}$/);
  assert.match(newDeviceName(() => 0), /^device-[a-z0-9]{6}$/);
});

test('settings from 0.1 lose their token and keep the rest as suggestions', () => {
  const old = {
    serverUrl: ' https://sync.example.com ',
    token: 'the-shared-token',
    vault: 'research',
    device: 'device-ab12cd',
    enabled: true,
    background: false,
  };
  const { settings, changed } = migrateSettings(old);
  assert.equal(changed, true, 'the caller must save, so the old token leaves the disk');
  assert.equal(settings.token, '');
  assert.equal(isSignedIn(settings), false);
  assert.deepEqual(
    { serverUrl: settings.serverUrl, vault: settings.vault, device: settings.device, user: settings.user },
    { serverUrl: 'https://sync.example.com', vault: 'research', device: 'device-ab12cd', user: '' },
  );
  assert.deepEqual({ enabled: settings.enabled, background: settings.background }, { enabled: true, background: false });
  assert.ok(!JSON.stringify(settings).includes('the-shared-token'));
});

test('settings saved by this version load unchanged, and fields of the wrong type fall back to defaults', () => {
  const loaded = migrateSettings({ ...SIGNED_IN });
  assert.deepEqual(loaded.settings, SIGNED_IN);
  assert.equal(loaded.changed, false);
  assert.equal(isSignedIn(loaded.settings), true);

  const odd = migrateSettings({ serverUrl: 5, token: null, enabled: 'yes', extra: 'ignored', password: 'never' }).settings;
  assert.deepEqual(odd, { serverUrl: '', token: '', user: '', vault: '', device: '', enabled: false, background: true });
});

test('signing in saves the server, user, device and token, and nothing else from the form', () => {
  const session = { token: 'new-token', user: { name: 'mira', admin: false }, device: 'mira-macbook' };
  const from01 = migrateSettings({ serverUrl: 'https://sync.example.com/', token: 'old', vault: 'research', device: 'd' }).settings;
  const same = applySignIn(from01, 'https://SYNC.example.com', session);
  assert.deepEqual(same, {
    serverUrl: 'https://SYNC.example.com',
    token: 'new-token',
    user: 'mira',
    vault: 'research',
    device: 'mira-macbook',
    enabled: false,
    background: true,
  });
  assert.deepEqual(Object.keys(same).sort(), ['background', 'device', 'enabled', 'serverUrl', 'token', 'user', 'vault']);

  // On another server the remembered vault name means nothing: the saved state is not that vault's.
  assert.equal(applySignIn(from01, 'https://other.example.com', session).vault, '');
  // A first sign-in has no earlier server to differ from.
  assert.equal(applySignIn(migrateSettings(null).settings, 'https://sync.example.com', session).vault, '');
});

test('signing out removes the token and turns sync off, keeping the suggestions', () => {
  const out = applySignOut(SIGNED_IN);
  assert.deepEqual(out, { ...SIGNED_IN, token: '', enabled: false });
  assert.equal(isSignedIn(out), false);
});

test('the platform name comes from the platform flags', () => {
  assert.equal(platformName({ isMacOS: true }), 'macos');
  assert.equal(platformName({ isWin: true }), 'windows');
  assert.equal(platformName({ isLinux: true }), 'linux');
  // A phone also reports the system it resembles; the app flag wins.
  assert.equal(platformName({ isIosApp: true, isMacOS: true, isMobile: true }), 'ios');
  assert.equal(platformName({ isAndroidApp: true, isLinux: true, isMobile: true }), 'android');
  assert.equal(platformName({ isMobile: true }), 'mobile');
  assert.equal(platformName({}), 'desktop');
});

// ---------------------------------------------------------------- joining a vault

test('saved sync state counts only when it records a vault', () => {
  assert.equal(hasSavedState({ epoch: 'e1', seq: 12, files: {} }), true);
  assert.equal(hasSavedState({ epoch: null, seq: 0, files: {} }), false);
  assert.equal(hasSavedState(null), false);
  assert.equal(hasSavedState('damaged'), false);
});

test('an empty folder joins without a question', () => {
  assert.deepEqual(joinPlan({ files: 0, hasState: false, stateVault: '', vault: 'research' }), {
    resume: false,
    discardState: true,
    confirm: false,
  });
});

test('a folder with notes and no saved state is asked about first', () => {
  assert.equal(joinPlan({ files: 40, hasState: false, stateVault: '', vault: 'research' }).confirm, true);
  // The vault name is remembered but the state file is gone: still a stranger to the vault.
  assert.equal(joinPlan({ files: 40, hasState: false, stateVault: 'research', vault: 'research' }).confirm, true);
});

test('the vault synced before resumes from its saved state without a question (upgrade from 0.1)', () => {
  assert.deepEqual(joinPlan({ files: 40, hasState: true, stateVault: 'research', vault: 'research' }), {
    resume: true,
    discardState: false,
    confirm: false,
  });
});

test("switching vaults discards the previous vault's state and asks before merging", () => {
  assert.deepEqual(joinPlan({ files: 40, hasState: true, stateVault: 'research', vault: 'journal' }), {
    resume: false,
    discardState: true,
    confirm: true,
  });
  // State left over from another server (the vault name was cleared at sign-in).
  assert.deepEqual(joinPlan({ files: 40, hasState: true, stateVault: '', vault: 'research' }), {
    resume: false,
    discardState: true,
    confirm: true,
  });
});

test('a vault created just now is never the copy the saved state belongs to', () => {
  const plan = joinPlan({ files: 3, hasState: true, stateVault: 'research', vault: 'research', created: true });
  assert.deepEqual(plan, { resume: false, discardState: true, confirm: true });
});

test('the confirmation states the count, the merge and that nothing is deleted', () => {
  const text = joinConfirmText(40, 'journal');
  assert.match(text, /40 files/);
  assert.match(text, /merged with the vault "journal"/);
  assert.match(text, /Nothing will be deleted\./);
  assert.match(joinConfirmText(1, 'journal'), /1 file\. It will be merged/);
});

// ---------------------------------------------------------------- text

test('sizes are shown in the largest fitting unit', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1023), '1023 B');
  assert.equal(formatBytes(1024), '1 KB');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(88 * 1024 * 1024), '88 MB');
  assert.equal(formatBytes(1.2 * 1024 ** 3), '1.2 GB');
  assert.equal(formatBytes(3 * 1024 ** 5), '3072 TB');
  assert.equal(formatBytes(Number.NaN), '0 B');
});

test('the last change is shown relative to now', () => {
  const now = Date.UTC(2026, 11, 5, 12, 0, 0);
  const minute = 60_000;
  assert.equal(formatLastChange(null, now), 'no changes yet');
  assert.equal(formatLastChange(now - 20_000, now), 'changed just now');
  assert.equal(formatLastChange(now + 5_000, now), 'changed just now', 'a clock that is slightly ahead');
  assert.equal(formatLastChange(now - 2 * minute, now), 'changed 2 min ago');
  assert.equal(formatLastChange(now - 60 * minute, now), 'changed 1 hour ago');
  assert.equal(formatLastChange(now - 5 * 60 * minute, now), 'changed 5 hours ago');
  assert.equal(formatLastChange(now - 9 * 24 * 60 * minute, now), 'changed 9 days ago');
  assert.equal(
    vaultMeta({ files: 864, bytes: 740 * 1024 * 1024, lastChangeAt: now - 2 * minute }, now),
    '864 files · 740 MB · changed 2 min ago',
  );
  assert.equal(vaultMeta({ files: 1, bytes: 0, lastChangeAt: null }, now), '1 file · 0 B · no changes yet');
  assert.equal(vaultMeta({ files: 2140, bytes: 10, lastChangeAt: null }, now), '2,140 files · 10 B · no changes yet');
});

test('roles, hosts and percentages', () => {
  assert.deepEqual([roleLabel('owner'), roleLabel('editor'), roleLabel('reader')], ['Owner', 'Editor', 'Read only']);
  assert.equal(hostOf('https://sync.homelab.net/'), 'sync.homelab.net');
  assert.equal(hostOf('http://127.0.0.1:8787'), '127.0.0.1:8787');
  assert.equal(percent(536, 864), 62);
  assert.equal(percent(0, 0), 100);
  assert.equal(percent(863, 864), 99, 'never 100 before the last file');
  assert.equal(percent(864, 864), 100);
});

test('the status bar text, with the read-only and sign-in markings', () => {
  const normal = { signedIn: true, readOnly: false };
  assert.equal(statusText('stopped', normal), 'Sync: off');
  assert.equal(statusText('connecting', normal), 'Sync: connecting…');
  assert.equal(statusText('syncing', normal), 'Sync: syncing…');
  assert.equal(statusText('idle', normal), 'Sync: synced');
  assert.equal(statusText('offline', normal), 'Sync: offline');
  assert.equal(statusText('error', normal), 'Sync: error');

  const reader = { signedIn: true, readOnly: true };
  assert.equal(statusText('idle', reader), 'Sync: synced (read only)');
  assert.equal(statusText('syncing', reader), 'Sync: syncing… (read only)');
  assert.equal(statusText('stopped', reader), 'Sync: off');

  const signedOut = { signedIn: false, readOnly: false };
  assert.equal(statusText('stopped', signedOut), 'Sync: off (sign in)');
  assert.equal(statusText('error', signedOut), 'Sync: error (sign in)');
});

test('each sign-in failure has its own message', () => {
  assert.match(signInMessage('unauthorized', 'x'), /Wrong username or password/);
  assert.match(signInMessage('not-found', 'x'), /older than the plugin.*Upgrade the server/);
  assert.match(signInMessage('throttled', 'x'), /Wait .* before trying again/);
  assert.match(signInMessage('network', 'x'), /could not be reached/);
  assert.match(signInMessage('bad-request', 'a device name is needed'), /a device name is needed/);
  assert.match(createVaultMessage('conflict', 'x'), /name is taken/);
  assert.equal(isTokenRejected('invalid token'), true);
  assert.equal(isTokenRejected('no access to vault'), false);
  assert.equal(isTokenRejected(undefined), false);
});

// ---------------------------------------------------------------- today's counts

test("today's counts start again on a new day and survive damaged data", () => {
  const morning = new Date(2026, 11, 5, 9, 0);
  const evening = new Date(2026, 11, 5, 23, 59);
  const nextDay = new Date(2026, 11, 6, 0, 1);
  assert.equal(dayKey(morning), '2026-12-05');

  let counts = countsFor(null, morning);
  assert.deepEqual(counts, { day: '2026-12-05', sent: 0, received: 0 });
  counts = addCounts(counts, 'sent', 3, morning);
  counts = addCounts(counts, 'received', 2, evening);
  assert.deepEqual(counts, { day: '2026-12-05', sent: 3, received: 2 });
  assert.equal(countsText(counts), '3 sent · 2 received');

  assert.deepEqual(countsFor(counts, nextDay), { day: '2026-12-06', sent: 0, received: 0 });
  assert.deepEqual(addCounts(counts, 'sent', 1, nextDay), { day: '2026-12-06', sent: 1, received: 0 });
  assert.deepEqual(countsFor({ day: '2026-12-05', sent: 'many', received: -4 }, morning), {
    day: '2026-12-05',
    sent: 0,
    received: 0,
  });
});

/** A device whose engine is watched by an ActivityTracker, as the plugin's is. */
async function trackedDevice(name: string, vault: string, files: Record<string, string> = {}) {
  const dir = nodePath.join(h.root, `${vault}-${name}`);
  await fsp.mkdir(dir, { recursive: true });
  for (const [path, text] of Object.entries(files)) await fsp.writeFile(nodePath.join(dir, path), text);
  const token = await h.signIn(url, 'tester', `${vault}-${name}`);
  await h.grant(url, vault, 'tester');
  const counts = { sent: 0, received: 0 };
  const tracker = new ActivityTracker((direction, n) => (counts[direction] += n));
  const engine = new SyncEngine({
    url,
    token,
    vault,
    device: `${vault}-${name}`,
    fs: tracker.wrapFs(new NodeFS(dir)),
    store: tracker.wrapStore(new JsonStateStore(nodePath.join(dir, '.vaultsync', 'state.json'))),
    pushDelayMs: 10,
    onStatus: (status) => tracker.status(status),
    onProgress: (done, total) => tracker.progress(done, total),
  });
  h.engines.push(engine);
  await engine.start();
  return {
    dir,
    counts,
    engine,
    async write(path: string, text: string): Promise<void> {
      await fsp.writeFile(nodePath.join(dir, path), text);
      engine.notifyLocal(path);
    },
    async remove(path: string): Promise<void> {
      await fsp.rm(nodePath.join(dir, path));
      engine.notifyLocal(path);
    },
    read: (path: string) => fsp.readFile(nodePath.join(dir, path), 'utf8').catch(() => null),
  };
}

test('changes sent and received are counted from what the engine does', async () => {
  const a = await h.device('a', 'counted', url);
  await a.write('one.md', '1\n');
  await a.write('two.md', '2\n');
  await a.engine.flush();

  // Joins with one file of its own and one that is already identical on the server.
  const b = await trackedDevice('b', 'counted', { 'mine.md': 'mine\n', 'one.md': '1\n' });
  await waitFor('b has the vault', async () => (await b.read('two.md')) === '2\n');
  await waitFor("b's file reaches a", async () => (await a.read('mine.md')) === 'mine\n');
  // The engine saves its state a second after a change; the sent count follows that save.
  await waitFor('the join is counted', () => b.counts.sent === 1 && b.counts.received === 1, 4000);
  assert.deepEqual(b.counts, { sent: 1, received: 1 }, 'two.md received, mine.md sent, the identical one.md neither');

  await b.write('mine.md', 'mine, edited\n');
  await b.remove('one.md');
  await waitFor('the edit and the deletion reach a', async () => (await a.read('mine.md')) === 'mine, edited\n' && (await a.read('one.md')) === null);
  await waitFor('both are counted as sent', () => b.counts.sent === 3, 4000);

  await a.write('two.md', '2, edited\n');
  await a.remove('mine.md');
  await waitFor('the edit and the deletion reach b', async () => (await b.read('two.md')) === '2, edited\n' && (await b.read('mine.md')) === null);
  await waitFor('both are counted as received', () => b.counts.received === 3);

  await b.engine.stop();
  assert.deepEqual(b.counts, { sent: 3, received: 3 }, 'stopping saves the state and counts nothing twice');
});

test('a merge counts as one change received and one sent', async () => {
  const a = await h.device('a', 'counted-merge', url);
  await a.write('note.md', 'line one\nline two\nline three\n');
  await a.engine.flush();
  const b = await trackedDevice('b', 'counted-merge');
  await waitFor('b has the note', async () => (await b.read('note.md')) !== null);
  await waitFor('the first copy is counted', () => b.counts.received === 1);
  await b.engine.stop();

  // Both sides edit different lines while b is away.
  await a.write('note.md', 'line one, from a\nline two\nline three\n');
  await a.engine.flush();
  await fsp.writeFile(nodePath.join(b.dir, 'note.md'), 'line one\nline two\nline three, from b\n');
  await b.engine.start();

  const merged = 'line one, from a\nline two\nline three, from b\n';
  await waitFor('the merge reaches a', async () => (await a.read('note.md')) === merged);
  await waitFor('the merge is counted both ways', () => b.counts.received === 2 && b.counts.sent === 1, 4000);
  await b.engine.stop();
  assert.deepEqual(b.counts, { sent: 1, received: 2 });
});

// ---------------------------------------------------------------- timers

/** A worker that was created without complaint and never does anything, as some WebViews give. */
function silentWorker(): TimerWorker & { messages: unknown[] } {
  return { messages: [], onmessage: null, postMessage(message) { this.messages.push(message); }, terminate() {} };
}

/** A worker that times as a real one does. */
function promptWorker(): TimerWorker {
  const handles = new Map<number, ReturnType<typeof setTimeout>>();
  const worker: TimerWorker = {
    onmessage: null,
    postMessage(message) {
      const { op, id, ms } = message as { op: string; id: number; ms: number };
      const report = () => worker.onmessage?.({ data: id });
      if (op === 'timeout') handles.set(id, setTimeout(report, ms));
      else if (op === 'interval') handles.set(id, setInterval(report, ms));
      else {
        clearTimeout(handles.get(id));
        clearInterval(handles.get(id));
      }
    },
    terminate() {
      for (const handle of handles.values()) clearTimeout(handle);
    },
  };
  return worker;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('timers still fire when the worker never answers, or cannot be made at all', async () => {
  for (const make of [() => silentWorker(), () => null, () => { throw new Error('workers are not allowed here'); }]) {
    const timers = new BackgroundTimers(make);
    let once = 0;
    let ticks = 0;
    let cleared = 0;
    timers.setTimeout(() => once++, 20);
    const interval = timers.setInterval(() => ticks++, 20);
    timers.clearTimeout(timers.setTimeout(() => cleared++, 20));
    await pause(130);
    timers.clearInterval(interval);
    const seen = ticks;
    await pause(60);
    assert.equal(once, 1);
    assert.ok(seen >= 3, `${seen} ticks`);
    assert.equal(ticks, seen, 'a cleared interval stops');
    assert.equal(cleared, 0, 'a cleared timeout never fires');
    timers.dispose();
  }
});

test('with a working worker each timer still fires once, not twice', async () => {
  const timers = new BackgroundTimers(promptWorker);
  let once = 0;
  let ticks = 0;
  timers.setTimeout(() => once++, 20);
  const interval = timers.setInterval(() => ticks++, 40);
  await pause(230);
  timers.clearInterval(interval);
  assert.equal(once, 1);
  assert.ok(ticks >= 4 && ticks <= 6, `${ticks} ticks in 230 ms at 40 ms`);
  timers.dispose();
});

test('typing reaches another device at once even where the background worker is dead', async () => {
  const b = await h.device('b', 'dead-worker', url);
  const timers = new BackgroundTimers(() => silentWorker());
  const dir = nodePath.join(h.root, 'dead-worker-tablet');
  await fsp.mkdir(dir, { recursive: true });
  const token = await h.signIn(url, 'tester', 'dead-worker-tablet');
  const engine = new SyncEngine({
    url,
    token,
    vault: 'dead-worker',
    device: 'dead-worker-tablet',
    fs: new NodeFS(dir),
    store: new JsonStateStore(nodePath.join(dir, '.vaultsync', 'state.json')),
    timers,
  });
  h.engines.push(engine);
  await engine.start();
  await engine.idle();

  // As the plugin does on a keystroke: the text changed, the engine is told, nothing else is done.
  await fsp.writeFile(nodePath.join(dir, 'note.md'), 'typed on the tablet\n');
  const typed = Date.now();
  engine.notifyLocal('note.md');
  await waitFor('the text to reach the other device', async () => (await b.read('note.md')) === 'typed on the tablet\n', 3000);
  assert.ok(Date.now() - typed < 1500, 'without waiting for a reconnect');
  timers.dispose();
});
