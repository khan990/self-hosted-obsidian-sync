import { App, MarkdownView, Modal, Notice, Plugin, PluginSettingTab, Setting, TFile, normalizePath } from 'obsidian';
import { SyncEngine } from '../core/engine.ts';
import type { FileStat, StateStore, Status, SyncState, Timers, VaultFS } from '../core/engine.ts';
import { decodeText, isTextPath } from '../core/merge.ts';
import { VAULT_RE } from '../core/protocol.ts';

interface Settings {
  serverUrl: string;
  token: string;
  vault: string;
  device: string;
  enabled: boolean;
  background: boolean;
}

const DEFAULTS: Settings = { serverUrl: '', token: '', vault: '', device: '', enabled: false, background: true };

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

export default class VaultSyncPlugin extends Plugin {
  settings: Settings = { ...DEFAULTS };
  private engine: SyncEngine | null = null;
  private unsaved: Unsaved = new Map();
  private timers: WorkerTimers | null = null;
  private throttlingDisabled = false;
  private statusEl: HTMLElement | null = null;

  async onload(): Promise<void> {
    this.settings = { ...DEFAULTS, ...((await this.loadData()) as Partial<Settings> | null) };
    if (!this.settings.device) {
      this.settings.device = `device-${Math.random().toString(36).slice(2, 8)}`;
      await this.saveData(this.settings);
    }
    this.statusEl = this.addStatusBarItem();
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
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  async restart(): Promise<void> {
    await this.engine?.stop();
    this.engine = null;
    this.timers?.dispose();
    this.timers = null;
    this.unsaved.clear();
    const s = this.settings;
    const background = s.enabled && s.background;
    if (background && !this.throttlingDisabled) this.throttlingDisabled = setBackgroundThrottling(false);
    else if (!background && this.throttlingDisabled) this.throttlingDisabled = !setBackgroundThrottling(true);
    if (!s.enabled) {
      this.setStatus('stopped');
      return;
    }
    if (!/^https?:\/\//.test(s.serverUrl) || !s.token || !VAULT_RE.test(s.vault)) {
      this.setStatus('error', 'check the server URL, token and vault name in settings');
      return;
    }
    const stateFile = normalizePath(
      `${this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`}/sync-state.json`,
    );
    const adapter = this.app.vault.adapter;
    const store: StateStore = {
      load: async () => {
        try {
          return JSON.parse(await adapter.read(stateFile)) as SyncState;
        } catch {
          return null;
        }
      },
      save: (state) => adapter.write(stateFile, JSON.stringify(state)),
    };
    if (s.background) {
      try {
        this.timers = new WorkerTimers();
      } catch (err) {
        console.warn('[VaultSync] worker timers unavailable, using normal timers', err);
      }
    }
    this.engine = new SyncEngine({
      timers: this.timers ?? undefined,
      url: s.serverUrl,
      token: s.token,
      vault: s.vault,
      device: s.device,
      fs: new ObsidianFS(this.app, this.unsaved),
      store,
      onStatus: (status, detail) => this.setStatus(status, detail),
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
    await this.engine.start();
  }

  private setStatus(status: Status, detail?: string): void {
    const labels: Record<Status, string> = {
      offline: 'offline',
      connecting: 'connecting…',
      syncing: 'syncing…',
      idle: 'synced',
      error: 'error',
      stopped: 'off',
    };
    this.statusEl?.setText(`Sync: ${labels[status]}`);
    this.statusEl?.setAttr('aria-label', detail ?? '');
    if (status === 'error' && detail) new Notice(`VaultSync: ${detail}`, 10_000);
  }
}

class VaultSyncSettingTab extends PluginSettingTab {
  private plugin: VaultSyncPlugin;

  constructor(app: App, plugin: VaultSyncPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    const s = this.plugin.settings;
    containerEl.empty();

    const text = (name: string, desc: string, key: 'serverUrl' | 'token' | 'vault' | 'device', placeholder: string) =>
      new Setting(containerEl)
        .setName(name)
        .setDesc(desc)
        .addText((t) => {
          if (key === 'token') t.inputEl.type = 'password';
          t.setPlaceholder(placeholder)
            .setValue(s[key])
            .onChange(async (value) => {
              s[key] = value.trim();
              await this.plugin.saveSettings();
            });
        });

    text('Server URL', 'Address of your VaultSync server.', 'serverUrl', 'https://sync.example.com');
    text('Token', 'The VAULTSYNC_TOKEN the server was started with.', 'token', '');
    text('Vault name', 'Devices using the same name share one vault. Letters, digits, - and _.', 'vault', 'notes');
    text('Device name', 'Shown in conflict file names and the server log.', 'device', 'laptop');

    new Setting(containerEl)
      .setName('Enable sync')
      .setDesc('Back up the vault before enabling sync on it for the first time.')
      .addToggle((t) =>
        t.setValue(s.enabled).onChange(async (value) => {
          s.enabled = value;
          await this.plugin.saveSettings();
          await this.plugin.restart();
        }),
      );

    new Setting(containerEl)
      .setName('Keep syncing in the background')
      .setDesc(
        'Keep full sync speed while the Obsidian window is hidden, covered or minimised. Uses slightly more ' +
          'battery. Desktop only: phones and tablets suspend background apps, so there sync resumes when you return.',
      )
      .addToggle((t) =>
        t.setValue(s.background).onChange(async (value) => {
          s.background = value;
          await this.plugin.saveSettings();
          await this.plugin.restart();
        }),
      );

    new Setting(containerEl)
      .setName('Apply changes')
      .setDesc('Reconnect with the settings above.')
      .addButton((b) => b.setButtonText('Reconnect').onClick(() => void this.plugin.restart()));
  }
}
