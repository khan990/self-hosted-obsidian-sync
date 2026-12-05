import { App, MarkdownView, Modal, Notice, Plugin, PluginSettingTab, Setting, TFile, normalizePath } from 'obsidian';
import { ApiError, createVault, logout } from '@vaultsync/core/api';
import type { Session } from '@vaultsync/core/api';
import { SyncEngine } from '@vaultsync/core/engine';
import type { FileStat, StateStore, Status, SyncState, Timers, VaultFS } from '@vaultsync/core/engine';
import { decodeText, isTextPath } from '@vaultsync/core/merge';
import { VAULT_RE } from '@vaultsync/core/protocol';
import type { Role } from '@vaultsync/core/protocol';
import { ActivityTracker, addCounts, countsFor, countsText } from './activity.ts';
import type { DayCounts, Direction } from './activity.ts';
import { ProgressModal, SignInModal, VaultPickerModal, confirmJoin } from './modals.ts';
import type { Host, PickerMode } from './modals.ts';
import {
  DEFAULTS,
  applySignIn,
  applySignOut,
  hasSavedState,
  isSignedIn,
  joinPlan,
  migrateSettings,
  newDeviceName,
} from './settings.ts';
import type { Settings } from './settings.ts';
import { injectStyles, removeStyles } from './styles.ts';
import { hostOf, isTokenRejected, isVaultRefused, roleLabel, statusSentence, statusText } from './text.ts';

/**
 * Timers that run in a worker. Chromium slows timers in hidden or covered
 * windows to once a second and, after five minutes, to once a minute; worker
 * timers are exempt, so sync keeps its pace while Obsidian is in the background.
 */
class WorkerTimers implements Timers {
  private worker: Worker;
  private callbacks = new Map<number, { fn: () => void; repeat: boolean }>();
  private nextId = 1;

  constructor() {
    const source = `
      const handles = new Map();
      onmessage = (e) => {
        const { op, id, ms } = e.data;
        if (op === 'timeout') handles.set(id, setTimeout(() => { handles.delete(id); postMessage(id); }, ms));
        else if (op === 'interval') handles.set(id, setInterval(() => postMessage(id), ms));
        else { clearTimeout(handles.get(id)); clearInterval(handles.get(id)); handles.delete(id); }
      };`;
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    this.worker = new Worker(url);
    URL.revokeObjectURL(url);
    this.worker.onmessage = (e: MessageEvent<number>) => {
      const entry = this.callbacks.get(e.data);
      if (!entry) return;
      if (!entry.repeat) this.callbacks.delete(e.data);
      entry.fn();
    };
  }

  private add(op: 'timeout' | 'interval', fn: () => void, ms: number): number {
    const id = this.nextId++;
    this.callbacks.set(id, { fn, repeat: op === 'interval' });
    this.worker.postMessage({ op, id, ms });
    return id;
  }

  setTimeout(fn: () => void, ms: number): unknown {
    return this.add('timeout', fn, ms);
  }

  setInterval(fn: () => void, ms: number): unknown {
    return this.add('interval', fn, ms);
  }

  clearTimeout(handle: unknown): void {
    if (typeof handle !== 'number') return;
    this.callbacks.delete(handle);
    this.worker.postMessage({ op: 'clear', id: handle });
  }

  clearInterval(handle: unknown): void {
    this.clearTimeout(handle);
  }

  dispose(): void {
    this.worker.terminate();
    this.callbacks.clear();
  }
}

/**
 * Desktop only: ask Electron not to slow this window down while it is hidden.
 * Uses Electron access that Obsidian does not document, so failure is expected
 * on some versions and simply leaves the default behaviour in place.
 */
function setBackgroundThrottling(allowed: boolean): boolean {
  try {
    const w = window as unknown as {
      require?: (name: string) => { remote?: ElectronRemote } | undefined;
      electron?: { remote?: ElectronRemote };
    };
    const remote = w.electron?.remote ?? w.require?.('electron')?.remote;
    const contents = remote?.getCurrentWebContents?.();
    if (!contents?.setBackgroundThrottling) return false;
    contents.setBackgroundThrottling(allowed);
    return true;
  } catch {
    return false;
  }
}

interface ElectronRemote {
  getCurrentWebContents?: () => { setBackgroundThrottling?: (allowed: boolean) => void } | undefined;
}

/**
 * Text typed into an editor that Obsidian has not written to disk yet (it
 * autosaves about two seconds after a keystroke). While an entry is fresh it
 * is the file's content as far as sync is concerned, which is what lets
 * keystrokes sync without waiting for the autosave.
 */
type Unsaved = Map<string, { text: string; at: number }>;
const UNSAVED_MAX_AGE_MS = 10_000;

/** The vault through Obsidian's own API, so the app sees every change the engine makes. */
class ObsidianFS implements VaultFS {
  private app: App;
  private unsaved: Unsaved;

  constructor(app: App, unsaved: Unsaved) {
    this.app = app;
    this.unsaved = unsaved;
  }

  private unsavedBytes(path: string): Uint8Array | null {
    const entry = this.unsaved.get(path);
    if (!entry) return null;
    if (Date.now() - entry.at > UNSAVED_MAX_AGE_MS) {
      // Obsidian has long since saved (or dropped) this text; the disk is the truth again.
      this.unsaved.delete(path);
      return null;
    }
    return new TextEncoder().encode(entry.text);
  }

  /** An editor showing this file in source or live-preview mode, if any. */
  private openView(path: string): MarkdownView | null {
    for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
      const view = leaf.view;
      if (view instanceof MarkdownView && view.file?.path === path && view.getMode() === 'source') return view;
    }
    return null;
  }

  private file(path: string): TFile | null {
    const found = this.app.vault.getAbstractFileByPath(normalizePath(path));
    return found instanceof TFile ? found : null;
  }

  async list(): Promise<FileStat[]> {
    return this.app.vault.getFiles().map((f) => ({ path: f.path, mtime: f.stat.mtime, size: f.stat.size }));
  }

  async stat(path: string): Promise<FileStat | null> {
    const f = this.file(path);
    if (!f) return null;
    const unsaved = this.unsavedBytes(path);
    return { path: f.path, mtime: f.stat.mtime, size: unsaved ? unsaved.length : f.stat.size };
  }

  async read(path: string): Promise<Uint8Array> {
    const f = this.file(path);
    if (!f) throw new Error(`not found: ${path}`);
    return this.unsavedBytes(path) ?? new Uint8Array(await this.app.vault.readBinary(f));
  }

  /**
   * Change an open editor's text to `text`, touching only the part that
   * differs so the cursor and scroll position stay put, then save it.
   */
  private async writeThroughEditor(view: MarkdownView, text: string): Promise<void> {
    const editor = view.editor;
    const current = editor.getValue();
    if (current !== text) {
      let start = 0;
      const max = Math.min(current.length, text.length);
      while (start < max && current[start] === text[start]) start++;
      let endCurrent = current.length;
      let endText = text.length;
      while (endCurrent > start && endText > start && current[endCurrent - 1] === text[endText - 1]) {
        endCurrent--;
        endText--;
      }
      editor.replaceRange(text.slice(start, endText), editor.offsetToPos(start), editor.offsetToPos(endCurrent));
    }
    await view.save();
  }

  async write(path: string, data: Uint8Array, mtime?: number): Promise<void> {
    // If the note is open for editing, update the editor itself: writing the
    // file underneath an editor with unsaved text would race its autosave.
    const view = isTextPath(path) ? this.openView(path) : null;
    const text = view ? decodeText(data) : null;
    if (view && text !== null && !text.includes('\r')) {
      try {
        await this.writeThroughEditor(view, text);
        this.unsaved.delete(path);
        return;
      } catch (err) {
        console.warn('[VaultSync] could not update the open editor, writing the file instead', err);
      }
    }
    this.unsaved.delete(path);
    const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
    const options = mtime && mtime > 0 ? { mtime } : undefined;
    const existing = this.file(path);
    if (existing) {
      await this.app.vault.modifyBinary(existing, buffer, options);
      return;
    }
    const parts = path.split('/').slice(0, -1);
    for (let i = 1; i <= parts.length; i++) {
      const folder = parts.slice(0, i).join('/');
      if (!this.app.vault.getAbstractFileByPath(folder)) {
        await this.app.vault.createFolder(folder).catch(() => {
          // created concurrently
        });
      }
    }
    await this.app.vault.createBinary(path, buffer, options);
  }

  async remove(path: string): Promise<void> {
    this.unsaved.delete(path);
    const f = this.file(path);
    // Goes to the trash the user configured, so a remote delete is always recoverable.
    if (f) await this.app.fileManager.trashFile(f);
  }
}

class ConfirmModal extends Modal {
  private message: string;
  private resolve: (ok: boolean) => void;
  private answered = false;

  constructor(app: App, message: string, resolve: (ok: boolean) => void) {
    super(app);
    this.message = message;
    this.resolve = resolve;
  }

  onOpen(): void {
    this.titleEl.setText('VaultSync');
    this.contentEl.createEl('p', { text: this.message });
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText('Keep sync paused').setCta().onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText('Delete them everywhere')
          .setWarning()
          .onClick(() => {
            this.answered = true;
            this.resolve(true);
            this.close();
          }),
      );
  }

  onClose(): void {
    if (!this.answered) this.resolve(false);
  }
}

export default class VaultSyncPlugin extends Plugin implements Host {
  settings: Settings = { ...DEFAULTS };
  status: Status = 'stopped';
  statusDetail: string | undefined;
  progress: { done: number; total: number } | null = null;
  /** The user's role in the chosen vault, once the vault list or the server has said. */
  role: Role | null = null;
  /** The server refused the saved token. Sync is stopped until the user signs in again. */
  tokenRejected = false;
  counts: DayCounts = countsFor(null, new Date());
  private engine: SyncEngine | null = null;
  private unsaved: Unsaved = new Map();
  private timers: WorkerTimers | null = null;
  private throttlingDisabled = false;
  private statusEl: HTMLElement | null = null;
  private listeners = new Set<() => void>();
  private queue: Promise<void> = Promise.resolve();
  private countsTimer: number | null = null;

  async onload(): Promise<void> {
    const { settings, changed } = migrateSettings(await this.loadData());
    this.settings = settings;
    let save = changed;
    if (!settings.device) {
      settings.device = newDeviceName();
      save = true;
    }
    // Saved at once when it held a 0.1 token, so that token does not stay on disk.
    if (save) await this.saveData(settings);
    this.counts = countsFor(await this.readJson(this.dataFile('activity.json')), new Date());

    injectStyles(document);
    this.register(() => removeStyles(document));

    this.statusEl = this.addStatusBarItem();
    this.statusEl.addClass('vaultsync-status');
    this.registerDomEvent(this.statusEl, 'click', () => {
      if (this.needsSignIn()) this.openSignIn();
    });
    this.setStatus('stopped');
    this.addSettingTab(new VaultSyncSettingTab(this.app, this));
    this.addCommand({
      id: 'sync-now',
      name: 'Sync now',
      callback: () => {
        if (!this.engine) new Notice('VaultSync is not running. Enable it in settings.');
        else void this.engine.syncNow().then(() => new Notice('VaultSync: vault checked'));
      },
    });
    this.addCommand({ id: 'reconnect', name: 'Reconnect', callback: () => void this.restart() });

    // Reconnect at once when the network or the window comes back, instead of waiting out the retry delay.
    const wake = (): void => this.engine?.wake();
    this.registerDomEvent(window, 'online', wake);
    this.registerDomEvent(window, 'focus', wake);
    this.registerDomEvent(document, 'visibilitychange', wake);

    // Wait for the vault to finish loading: before that the file list is
    // incomplete and Obsidian fires a "create" event for every existing file.
    this.app.workspace.onLayoutReady(() => {
      const notify = (path: string): void => this.engine?.notifyLocal(path);
      this.registerEvent(this.app.vault.on('create', (f) => notify(f.path)));
      this.registerEvent(
        this.app.vault.on('modify', (f) => {
          // Saved to disk: the file itself is current again.
          this.unsaved.delete(f.path);
          notify(f.path);
        }),
      );
      this.registerEvent(
        this.app.vault.on('delete', (f) => {
          this.unsaved.delete(f.path);
          notify(f.path);
        }),
      );
      // Fires on every keystroke, well before Obsidian autosaves the note.
      this.registerEvent(
        this.app.workspace.on('editor-change', (editor, info) => {
          const file = info.file;
          if (!this.engine || !file || !isTextPath(file.path)) return;
          this.unsaved.set(file.path, { text: editor.getValue(), at: Date.now() });
          notify(file.path);
        }),
      );
      this.registerEvent(
        this.app.vault.on('rename', (f, oldPath) => {
          this.unsaved.delete(oldPath);
          if (f instanceof TFile) {
            notify(oldPath);
            notify(f.path);
          } else {
            // A folder rename moves every file below it; a full scan finds them all.
            void this.engine?.syncNow();
          }
        }),
      );
      void this.restart();
    });
  }

  onunload(): void {
    const timers = this.timers;
    void this.engine?.stop().finally(() => timers?.dispose());
    this.engine = null;
    this.timers = null;
    if (this.throttlingDisabled) setBackgroundThrottling(true);
    if (this.countsTimer !== null) {
      window.clearTimeout(this.countsTimer);
      void this.saveCounts();
    }
    this.listeners.clear();
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  // ---------------------------------------------------------------- what the dialogs and the settings tab use

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  fileCount(): number {
    return this.app.vault.getFiles().length;
  }

  /** Signed out, or holding a token the server no longer accepts. */
  needsSignIn(): boolean {
    return !isSignedIn(this.settings) || this.tokenRejected;
  }

  openSignIn(): void {
    new SignInModal(this.app, this).open();
  }

  openVaultPicker(mode: PickerMode): void {
    new VaultPickerModal(this.app, this, mode).open();
  }

  completeSignIn(url: string, session: Session): Promise<void> {
    return this.serial(async () => {
      await this.stopEngine();
      this.settings = applySignIn(this.settings, url, session);
      this.tokenRejected = false;
      this.role = null;
      await this.saveSettings();
      this.setStatus('stopped');
    });
  }

  /** Stops sync and forgets the token. The vault's files and the saved sync state stay as they are. */
  async signOut(): Promise<void> {
    const { serverUrl, token } = this.settings;
    await this.serial(async () => {
      await this.stopEngine();
      this.settings = applySignOut(this.settings);
      this.tokenRejected = false;
      this.role = null;
      await this.saveSettings();
      this.setStatus('stopped');
    });
    if (!token) return;
    try {
      await logout(serverUrl, token);
    } catch (err) {
      // A token the server already refuses needs no revoking.
      if (err instanceof ApiError && err.kind === 'unauthorized') return;
      new Notice(
        'VaultSync: signed out on this device, but the server could not be asked to revoke the token. ' +
          'An administrator can revoke this device from the dashboard.',
        10_000,
      );
    }
  }

  joinVault(name: string, options: { create: boolean; role?: Role }): Promise<boolean> {
    return this.serial(async () => {
      const s = this.settings;
      const running = this.engine !== null && this.status !== 'error' && this.status !== 'stopped';
      if (!options.create && name === s.vault && s.enabled && running) return true;

      const plan = joinPlan({
        files: this.fileCount(),
        hasState: hasSavedState(await this.readJson(this.dataFile('sync-state.json'))),
        stateVault: s.vault,
        vault: name,
        created: options.create,
      });
      if (plan.discardState) {
        // Leaving the previous vault. Stop first: stopping writes the state file once more.
        await this.stopEngine();
        const stateFile = this.dataFile('sync-state.json');
        if (await this.app.vault.adapter.exists(stateFile)) await this.app.vault.adapter.remove(stateFile);
        this.role = null;
        if (s.vault !== '') {
          s.vault = '';
          await this.saveSettings();
        }
        this.setStatus('stopped');
      }
      // Asked before anything is sent or received. Saying no leaves the plugin signed in with no vault.
      if (plan.confirm && !(await confirmJoin(this.app, this.fileCount(), name))) return false;
      if (options.create) await createVault(s.serverUrl, s.token, name);

      s.vault = name;
      s.enabled = true;
      this.role = options.create ? 'owner' : (options.role ?? null);
      await this.saveSettings();
      if (!plan.resume) {
        this.setStatus('connecting');
        new ProgressModal(this.app, this, name).open();
      }
      await this.startEngine();
      return true;
    });
  }

  restart(): Promise<void> {
    return this.serial(() => this.startEngine());
  }

  // ---------------------------------------------------------------- engine

  /** Starting, stopping and switching run one after another, never interleaved. */
  private serial<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private dataFile(name: string): string {
    return normalizePath(`${this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`}/${name}`);
  }

  private async readJson(file: string): Promise<unknown> {
    try {
      return JSON.parse(await this.app.vault.adapter.read(file));
    } catch {
      return null;
    }
  }

  private async stopEngine(): Promise<void> {
    const engine = this.engine;
    this.engine = null;
    await engine?.stop();
    this.timers?.dispose();
    this.timers = null;
    this.unsaved.clear();
    this.progress = null;
  }

  private async startEngine(): Promise<void> {
    await this.stopEngine();
    // A new attempt: the server may accept the token again (for example after its data was restored).
    const wasRejected = this.tokenRejected;
    const s = this.settings;
    const background = s.enabled && s.background;
    if (background && !this.throttlingDisabled) this.throttlingDisabled = setBackgroundThrottling(false);
    else if (!background && this.throttlingDisabled) this.throttlingDisabled = !setBackgroundThrottling(true);
    if (!s.enabled) {
      this.setStatus('stopped');
      return;
    }
    if (!isSignedIn(s)) {
      this.setStatus('error', 'sign in to start syncing (Settings → VaultSync)');
      return;
    }
    if (!/^https?:\/\//.test(s.serverUrl)) {
      this.setStatus('error', 'the saved server address is not valid; sign out and sign in again');
      return;
    }
    if (!VAULT_RE.test(s.vault)) {
      this.setStatus('error', 'choose a vault to sync (Settings → VaultSync)');
      return;
    }
    this.tokenRejected = false;
    const stateFile = this.dataFile('sync-state.json');
    const adapter = this.app.vault.adapter;
    const store: StateStore = {
      load: async () => (await this.readJson(stateFile)) as SyncState | null,
      save: (state) => adapter.write(stateFile, JSON.stringify(state)),
    };
    if (s.background) {
      try {
        this.timers = new WorkerTimers();
      } catch (err) {
        console.warn('[VaultSync] worker timers unavailable, using normal timers', err);
      }
    }
    const tracker = new ActivityTracker((direction, n) => this.count(direction, n));
    const engine: SyncEngine = new SyncEngine({
      timers: this.timers ?? undefined,
      url: s.serverUrl,
      token: s.token,
      vault: s.vault,
      device: s.device,
      fs: tracker.wrapFs(new ObsidianFS(this.app, this.unsaved)),
      store: tracker.wrapStore(store),
      onStatus: (status, detail) => {
        tracker.status(status);
        // An engine that has been replaced still reports its own stop.
        if (this.engine === engine) this.onEngineStatus(status, detail);
      },
      onProgress: (done, total) => {
        tracker.progress(done, total);
        if (this.engine !== engine) return;
        this.progress = { done, total };
        this.emit();
      },
      onRole: (role) => {
        if (this.engine !== engine) return;
        this.role = role;
        this.showStatus();
      },
      log: (message) => console.log(`[VaultSync] ${message}`),
      confirmMassDelete: (missing, tracked) =>
        new Promise<boolean>((resolve) =>
          new ConfirmModal(
            this.app,
            `${missing} of the ${tracked} synced files are no longer in this vault. ` +
              'If you did not delete them on purpose, keep sync paused and check the vault.',
            resolve,
          ).open(),
        ),
    });
    this.engine = engine;
    if (wasRejected) this.showStatus();
    await engine.start();
  }

  private onEngineStatus(status: Status, detail?: string): void {
    let text = detail;
    if (status === 'error' && isTokenRejected(detail)) {
      // The engine has stopped itself. Nothing is removed: the user signs in again and sync resumes.
      this.tokenRejected = true;
      text = 'this device is no longer signed in. Sign in again in Settings → VaultSync; your files have not been changed';
    } else if (status === 'error' && isVaultRefused(detail)) {
      text = `you do not have access to the vault "${this.settings.vault}". Choose another in Settings → VaultSync`;
    }
    this.setStatus(status, text);
  }

  private setStatus(status: Status, detail?: string): void {
    this.status = status;
    this.statusDetail = detail;
    this.showStatus();
    if (status === 'error' && detail) new Notice(`VaultSync: ${detail}`, 10_000);
  }

  /** Bring the status bar and everything subscribed up to date. */
  private showStatus(): void {
    const needsSignIn = this.needsSignIn();
    this.statusEl?.setText(
      statusText(this.status, { signedIn: !needsSignIn, readOnly: this.role === 'reader' }),
    );
    this.statusEl?.setAttr('aria-label', needsSignIn ? 'Click to sign in to VaultSync' : (this.statusDetail ?? ''));
    this.statusEl?.toggleClass('is-clickable', needsSignIn);
    this.emit();
  }

  private emit(): void {
    for (const fn of [...this.listeners]) {
      try {
        fn();
      } catch (err) {
        console.error('[VaultSync] display update failed', err);
      }
    }
  }

  // ---------------------------------------------------------------- today's counts

  private count(direction: Direction, n: number): void {
    this.counts = addCounts(this.counts, direction, n, new Date());
    if (this.countsTimer === null) {
      this.countsTimer = window.setTimeout(() => {
        this.countsTimer = null;
        void this.saveCounts();
      }, 2000);
    }
    this.emit();
  }

  private async saveCounts(): Promise<void> {
    try {
      await this.app.vault.adapter.write(this.dataFile('activity.json'), JSON.stringify(this.counts));
    } catch (err) {
      console.warn('[VaultSync] could not save today\'s counts', err);
    }
  }
}

class VaultSyncSettingTab extends PluginSettingTab {
  private plugin: VaultSyncPlugin;
  private unsubscribe: (() => void) | null = null;
  private shape = '';
  /** Updates the parts of the page that change while it is open. */
  private refresh: (() => void) | null = null;

  constructor(app: App, plugin: VaultSyncPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    this.unsubscribe?.();
    this.render();
    this.unsubscribe = this.plugin.subscribe(() => {
      // Rebuild only when the page's rows change; otherwise update the text in place.
      if (this.shapeNow() !== this.shape) this.render();
      else this.refresh?.();
    });
  }

  hide(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.refresh = null;
    super.hide();
  }

  private shapeNow(): string {
    const s = this.plugin.settings;
    return JSON.stringify([isSignedIn(s), this.plugin.tokenRejected, s.serverUrl, s.user, s.vault, s.device, s.enabled]);
  }

  private render(): void {
    this.shape = this.shapeNow();
    this.refresh = null;
    this.containerEl.empty();
    if (isSignedIn(this.plugin.settings)) this.renderSignedIn();
    else this.renderSignedOut();
  }

  private backgroundSwitch(): void {
    const s = this.plugin.settings;
    new Setting(this.containerEl)
      .setName('Keep syncing in the background')
      .setDesc(
        'Keep full sync speed while the Obsidian window is hidden, covered or minimised. Uses slightly more ' +
          'battery. Desktop only: phones and tablets suspend background apps, so there sync resumes when you return.',
      )
      .addToggle((t) =>
        t.setValue(s.background).onChange(async (value) => {
          this.plugin.settings.background = value;
          await this.plugin.saveSettings();
          await this.plugin.restart();
        }),
      );
  }

  private renderSignedOut(): void {
    const s = this.plugin.settings;
    new Setting(this.containerEl)
      .setName('Not signed in')
      .setDesc(
        s.serverUrl
          ? `Sign in to ${hostOf(s.serverUrl)} to choose a vault and start syncing. Your files stay as they are.`
          : 'Sign in to your VaultSync server to choose a vault and start syncing.',
      )
      .addButton((b) => b.setButtonText('Sign in').setCta().onClick(() => this.plugin.openSignIn()));
    this.backgroundSwitch();
  }

  private renderSignedIn(): void {
    const { containerEl, plugin } = this;
    const s = plugin.settings;
    const value = (setting: Setting, cls = ''): HTMLElement =>
      setting.controlEl.createDiv({ cls: `vaultsync-value ${cls}`.trim() });

    if (plugin.tokenRejected) {
      new Setting(containerEl)
        .setName('Sign in again')
        .setDesc("The server no longer accepts this device's token, so sync has stopped. Your files have not been changed.")
        .addButton((b) => b.setButtonText('Sign in').setCta().onClick(() => plugin.openSignIn()));
    }

    const status = new Setting(containerEl).setName('Status');
    const statusValue = value(status, 'vaultsync-dot');

    const account = value(new Setting(containerEl).setName('Account'));
    account.createEl('strong', { text: s.user });
    account.appendText(` on ${hostOf(s.serverUrl)}`);

    const vault = new Setting(containerEl).setName('Vault');
    const vaultValue = value(vault);
    vault.addButton((b) => {
      b.setButtonText(s.vault ? 'Switch' : 'Choose a vault').onClick(() => plugin.openVaultPicker('switch'));
      if (!s.vault) b.setCta();
    });

    value(new Setting(containerEl).setName('This device'), 'vaultsync-mono').setText(s.device);

    const counts = value(
      new Setting(containerEl).setName('Your changes today').setDesc('Counted on this device.'),
      'vaultsync-mono',
    );

    new Setting(containerEl)
      .setName('Enable sync')
      .setDesc('Back up the vault before enabling sync on it for the first time.')
      .addToggle((t) =>
        t.setValue(s.enabled).onChange(async (enabled) => {
          plugin.settings.enabled = enabled;
          // Recorded before saving so that the change of this switch alone does not rebuild the page under it.
          this.shape = this.shapeNow();
          await plugin.saveSettings();
          await plugin.restart();
        }),
      );
    this.backgroundSwitch();

    new Setting(containerEl)
      .setName('Reconnect')
      .setDesc('Close the connection to the server and open it again.')
      .addButton((b) => b.setButtonText('Reconnect').onClick(() => void plugin.restart()));

    new Setting(containerEl)
      .setName('Sign out of this device')
      .setDesc(
        'Stops sync and removes this device\'s token, here and on the server. The files in this vault are not touched.',
      )
      .addButton((b) =>
        b.setButtonText('Sign out of this device').onClick(() => {
          b.setDisabled(true);
          void plugin.signOut();
        }),
      );

    this.refresh = () => {
      const readOnly = plugin.role === 'reader';
      const label = statusText(plugin.status, { signedIn: !plugin.needsSignIn(), readOnly }).replace(/^Sync: /, '');
      statusValue.setText(label);
      statusValue.toggleClass('is-ok', plugin.status === 'idle');
      statusValue.toggleClass('is-bad', plugin.status === 'error');
      status.setDesc(statusSentence(plugin.status, plugin.statusDetail, readOnly));

      vaultValue.empty();
      const chosen = plugin.settings.vault;
      if (chosen) {
        vaultValue.createEl('strong', { text: chosen });
        if (plugin.role) vaultValue.appendText(` · ${roleLabel(plugin.role)}`);
      } else {
        vaultValue.setText('No vault chosen');
      }
      vault.setDesc(readOnly ? 'Read only: changes you make here stay on this device and are not sent.' : '');

      counts.setText(countsText(countsFor(plugin.counts, new Date())));
    };
    this.refresh();
  }
}
