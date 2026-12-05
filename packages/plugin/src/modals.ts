// The dialogs of the set-up flow: sign in, choose a vault, confirm a merge,
// and watch the first sync.

import { App, Modal, Platform, Setting } from 'obsidian';
import { ApiError, listVaults, login, reachable } from '@vaultsync/core/api';
import type { Session, VaultInfo } from '@vaultsync/core/api';
import type { Status } from '@vaultsync/core/engine';
import { VAULT_RE } from '@vaultsync/core/protocol';
import type { Role } from '@vaultsync/core/protocol';
import { platformName } from './settings.ts';
import type { Settings } from './settings.ts';
import {
  VAULT_NAME_RULE,
  createVaultMessage,
  joinConfirmText,
  percent,
  plural,
  roleLabel,
  signInMessage,
  vaultMeta,
} from './text.ts';

/** What the dialogs need from the plugin. */
export interface Host {
  settings: Settings;
  status: Status;
  statusDetail: string | undefined;
  /** Progress of the catch-up after joining, once the server has said how much there is. */
  progress: { done: number; total: number } | null;
  /** How many files this folder holds that sync would look at. */
  fileCount(): number;
  completeSignIn(url: string, session: Session): Promise<void>;
  signOut(): Promise<void>;
  /**
   * Make `name` this folder's vault and start syncing. Resolves false when
   * the user declined the merge confirmation. Rejects with an ApiError when a
   * new vault could not be created.
   */
  joinVault(name: string, options: { create: boolean; role?: Role }): Promise<boolean>;
  openVaultPicker(mode: PickerMode): void;
  /** Call `fn` whenever status, role, progress or counts change. Returns the function that stops it. */
  subscribe(fn: () => void): () => void;
}

export type PickerMode = 'setup' | 'switch';

const STEPS = ['Sign in', 'Choose vault', 'Sync'];

function header(modal: Modal, step: number | null, title: string): HTMLElement {
  modal.modalEl.addClass('vaultsync-modal');
  const { contentEl } = modal;
  contentEl.empty();
  if (step !== null) {
    const steps = contentEl.createDiv({ cls: 'vaultsync-steps' });
    STEPS.forEach((name, i) => {
      if (i > 0) steps.createDiv({ cls: 'vaultsync-step-line' });
      const cls = i + 1 === step ? 'is-current' : i + 1 < step ? 'is-done' : '';
      const el = steps.createSpan({ text: `${i + 1} ${name}`, cls });
      if (i + 1 === step) el.setAttr('aria-current', 'step');
    });
  }
  contentEl.createEl('h2', { text: title, cls: 'vaultsync-title' });
  return contentEl.createEl('p', { cls: 'vaultsync-lead' });
}

function field(
  parent: HTMLElement,
  label: string,
  options: { type?: string; value?: string; placeholder?: string; hint?: string; mono?: boolean } = {},
): { input: HTMLInputElement; wrap: HTMLElement } {
  const box = parent.createDiv({ cls: 'vaultsync-field' });
  const labelEl = box.createEl('label', { cls: 'vaultsync-label' });
  labelEl.createSpan({ text: label });
  if (options.hint) labelEl.createSpan({ text: options.hint, cls: 'vaultsync-hint' });
  const wrap = box.createDiv({ cls: 'vaultsync-input' });
  const input = wrap.createEl('input', { type: options.type ?? 'text' });
  input.value = options.value ?? '';
  if (options.placeholder) input.placeholder = options.placeholder;
  if (options.mono) input.addClass('vaultsync-mono');
  input.spellcheck = false;
  input.setAttr('autocapitalize', 'off');
  input.setAttr('autocorrect', 'off');
  input.setAttr('aria-label', label);
  return { input, wrap };
}

export class SignInModal extends Modal {
  private host: Host;
  private probeTimer: number | null = null;
  private probeRun = 0;

  constructor(app: App, host: Host) {
    super(app);
    this.host = host;
  }

  onOpen(): void {
    const s = this.host.settings;
    header(this, 1, 'Connect to VaultSync').setText(
      "Sign in to your server and we'll show the vaults you can sync into this folder.",
    );
    const form = this.contentEl.createEl('form');
    const url = field(form, 'Server address', { value: s.serverUrl, placeholder: 'https://sync.example.com', mono: true });
    url.wrap.addClass('has-probe');
    const probe = url.wrap.createSpan({ cls: 'vaultsync-probe' });
    probe.setAttr('aria-live', 'polite');
    const user = field(form, 'Username', { value: s.user });
    const password = field(form, 'Password', { type: 'password' });
    password.input.autocomplete = 'off';
    const device = field(form, 'This device', { value: s.device, hint: 'shown to your admin', mono: true });
    const error = form.createDiv({ cls: 'vaultsync-error' });
    error.setAttr('role', 'alert');
    const submit = form.createEl('button', { text: 'Sign in', cls: 'mod-cta vaultsync-primary', type: 'submit' });
    this.contentEl.createEl('p', {
      cls: 'vaultsync-note',
      text: 'Your password is never stored. This device keeps a token you can revoke from the server.',
    });

    const showProbe = (text: string, cls: '' | 'is-ok' | 'is-bad'): void => {
      probe.setText(text);
      probe.removeClass('is-ok', 'is-bad');
      if (cls) probe.addClass(cls);
    };
    const check = (): void => {
      if (this.probeTimer !== null) window.clearTimeout(this.probeTimer);
      const run = ++this.probeRun;
      const address = url.input.value.trim();
      if (!address) return showProbe('', '');
      if (!/^https?:\/\/./i.test(address)) return showProbe('http:// or https://', '');
      showProbe('Checking…', '');
      // Wait for a pause in typing, and let only the latest answer show.
      this.probeTimer = window.setTimeout(() => {
        void reachable(address).then((ok) => {
          if (run !== this.probeRun) return;
          if (ok) showProbe('● Reachable', 'is-ok');
          else showProbe('Not reachable', 'is-bad');
        });
      }, 400);
    };
    url.input.addEventListener('input', check);
    check();

    let busy = false;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (busy) return;
      const address = url.input.value.trim();
      const username = user.input.value.trim();
      const deviceName = device.input.value.trim();
      // Held only for the request below; it is not written anywhere.
      const secret = password.input.value;
      if (!/^https?:\/\/./i.test(address)) {
        error.setText('Enter the server address, starting with http:// or https://.');
        url.input.focus();
        return;
      }
      if (!username || !secret || !deviceName) {
        error.setText('Enter your username, your password and a name for this device.');
        (!username ? user.input : !secret ? password.input : device.input).focus();
        return;
      }
      busy = true;
      submit.disabled = true;
      submit.setText('Signing in…');
      error.setText('');
      void (async () => {
        try {
          const session = await login(address, {
            username,
            password: secret,
            device: deviceName,
            platform: platformName(Platform),
          });
          password.input.value = '';
          await this.host.completeSignIn(address, session);
          this.close();
          this.host.openVaultPicker('setup');
        } catch (err) {
          const kind = err instanceof ApiError ? err.kind : 'server';
          error.setText(signInMessage(kind, err instanceof Error ? err.message : String(err)));
          if (kind === 'unauthorized') {
            // Everything else the user typed stays.
            password.input.value = '';
            password.input.focus();
          }
          busy = false;
          submit.disabled = false;
          submit.setText('Sign in');
        }
      })();
    });

    window.setTimeout(() => (!s.serverUrl ? url.input : !s.user ? user.input : password.input).focus(), 0);
  }

  onClose(): void {
    if (this.probeTimer !== null) window.clearTimeout(this.probeTimer);
    this.probeRun++;
    this.contentEl.empty();
  }
}

const NEW_VAULT = '';

export class VaultPickerModal extends Modal {
  private host: Host;
  private mode: PickerMode;
  private closed = false;

  constructor(app: App, host: Host, mode: PickerMode) {
    super(app);
    this.host = host;
    this.mode = mode;
  }

  onOpen(): void {
    void this.load();
  }

  onClose(): void {
    this.closed = true;
    this.contentEl.empty();
  }

  private start(): HTMLElement {
    return header(this, this.mode === 'setup' ? 2 : null, this.mode === 'setup' ? 'Choose a vault' : 'Switch vault');
  }

  /** "Sign out" while setting up, "Cancel" when switching: the way out that changes nothing else. */
  private leaveButton(parent: HTMLElement): HTMLButtonElement {
    const button = parent.createEl('button', { text: this.mode === 'setup' ? 'Sign out' : 'Cancel', type: 'button' });
    button.addEventListener('click', () => {
      if (this.mode === 'setup') {
        button.disabled = true;
        void this.host.signOut().finally(() => this.close());
      } else {
        this.close();
      }
    });
    return button;
  }

  private async load(): Promise<void> {
    const s = this.host.settings;
    this.start().setText('Loading your vaults…');
    let vaults: VaultInfo[];
    try {
      vaults = await listVaults(s.serverUrl, s.token);
    } catch (err) {
      if (this.closed) return;
      const kind = err instanceof ApiError ? err.kind : 'server';
      this.start().setText(
        kind === 'unauthorized'
          ? 'This device is no longer signed in. Sign in again from the VaultSync settings.'
          : kind === 'network'
            ? 'The server could not be reached, so the list of vaults is not available.'
            : `The list of vaults could not be loaded: ${err instanceof Error ? err.message : String(err)}`,
      );
      const actions = this.contentEl.createDiv({ cls: 'vaultsync-actions' });
      this.leaveButton(actions);
      const retry = actions.createEl('button', { text: 'Try again', cls: 'mod-cta', type: 'button' });
      retry.addEventListener('click', () => void this.load());
      return;
    }
    if (this.closed) return;
    this.show(vaults);
  }

  private show(vaults: VaultInfo[]): void {
    const s = this.host.settings;
    const files = this.host.fileCount();
    const lead = this.start();
    lead.appendText('Signed in as ');
    lead.createEl('strong', { text: s.user });
    lead.appendText(
      files === 0
        ? '. This folder is empty, so the vault you pick will be downloaded here.'
        : `. This folder has ${plural(files, 'file')}.`,
    );

    const form = this.contentEl.createEl('form');
    let selected = vaults.some((v) => v.name === s.vault) ? s.vault : (vaults[0]?.name ?? NEW_VAULT);
    const rows = new Map<string, HTMLElement>();
    const now = Date.now();

    const radio = (row: HTMLElement, value: string): HTMLInputElement => {
      const input = row.createEl('input', { type: 'radio' });
      input.name = 'vaultsync-vault';
      input.value = value;
      input.checked = value === selected;
      input.addEventListener('change', () => {
        if (!input.checked) return;
        selected = value;
        update();
      });
      rows.set(value, row);
      return input;
    };

    if (vaults.length === 0) {
      form.createDiv({
        cls: 'vaultsync-empty',
        text: 'You are not a member of any vault on this server yet. Start a new one from this folder, or ask an administrator to add you to a vault.',
      });
    } else {
      const list = form.createDiv({ cls: 'vaultsync-list' });
      list.setAttr('role', 'radiogroup');
      for (const vault of vaults) {
        const row = list.createEl('label', { cls: 'vaultsync-row' });
        radio(row, vault.name);
        const main = row.createDiv({ cls: 'vaultsync-row-main' });
        main.createDiv({ cls: 'vaultsync-row-name', text: vault.name });
        main.createDiv({ cls: 'vaultsync-row-meta', text: vaultMeta(vault, now) });
        row.createDiv({ cls: 'vaultsync-row-role', text: roleLabel(vault.role) });
      }
    }

    const fresh = form.createDiv({ cls: 'vaultsync-new' });
    const freshRow = fresh.createEl('label', { cls: 'vaultsync-row' });
    const freshRadio = radio(freshRow, NEW_VAULT);
    // With nothing else to pick, the choice is already made.
    if (vaults.length === 0) freshRadio.hide();
    freshRow.createDiv({ cls: 'vaultsync-row-main' }).createDiv({
      cls: 'vaultsync-row-name',
      text: '+ Start a new vault from this folder',
    });
    const name = field(fresh, 'Name of the new vault', { placeholder: 'notes', hint: 'letters, digits, - and _', mono: true });
    const nameBox = name.wrap.parentElement as HTMLElement;

    const error = form.createDiv({ cls: 'vaultsync-error' });
    error.setAttr('role', 'alert');
    const actions = form.createDiv({ cls: 'vaultsync-actions' });
    const leave = this.leaveButton(actions);
    const submit = actions.createEl('button', { cls: 'mod-cta', type: 'submit' });

    const update = (): void => {
      for (const [value, row] of rows) row.toggleClass('is-selected', value === selected);
      nameBox.toggle(selected === NEW_VAULT);
      submit.setText(selected === NEW_VAULT ? 'Create vault and sync' : `Sync ${selected} here`);
    };
    update();
    name.input.addEventListener('input', () => error.setText(''));

    let busy = false;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (busy) return;
      const create = selected === NEW_VAULT;
      const vault = create ? name.input.value.trim() : selected;
      if (create && !VAULT_RE.test(vault)) {
        error.setText(VAULT_NAME_RULE);
        name.input.focus();
        return;
      }
      busy = true;
      submit.disabled = leave.disabled = true;
      error.setText('');
      void (async () => {
        try {
          const role = vaults.find((v) => v.name === vault)?.role;
          if (await this.host.joinVault(vault, { create, role })) {
            this.close();
            return;
          }
          // The merge was declined: still signed in, no vault chosen, nothing changed.
        } catch (err) {
          const kind = err instanceof ApiError ? err.kind : 'server';
          error.setText(createVaultMessage(kind, err instanceof Error ? err.message : String(err)));
          if (create) name.input.focus();
        }
        busy = false;
        submit.disabled = leave.disabled = false;
      })();
    });
  }
}

/** Ask before a folder with files is merged with a vault. Closing the dialog means no. */
export function confirmJoin(app: App, files: number, vault: string): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let answer = false;
    const modal = new (class extends Modal {
      onOpen(): void {
        header(this, null, `Merge this folder with ${vault}?`).setText(joinConfirmText(files, vault));
        new Setting(this.contentEl)
          .addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
          .addButton((b) =>
            b
              .setButtonText('Merge and sync')
              .setCta()
              .onClick(() => {
                answer = true;
                this.close();
              }),
          );
      }

      onClose(): void {
        this.contentEl.empty();
        resolve(answer);
      }
    })(app);
    modal.open();
  });
}

/** Shows the first catch-up of a vault. It only watches: closing it leaves sync running. */
export class ProgressModal extends Modal {
  private host: Host;
  private vault: string;
  private unsubscribe: (() => void) | null = null;

  constructor(app: App, host: Host, vault: string) {
    super(app);
    this.host = host;
    this.vault = vault;
  }

  onOpen(): void {
    header(this, 3, `Syncing ${this.vault}`).setText(
      'You can close this window. Notes appear in the file explorer as they arrive.',
    );
    const head = this.contentEl.createDiv({ cls: 'vaultsync-progress-head' });
    const percentEl = head.createDiv({ cls: 'vaultsync-percent' });
    const countEl = head.createDiv({ cls: 'vaultsync-progress-count' });
    const bar = this.contentEl.createDiv({ cls: 'vaultsync-bar' });
    bar.setAttr('role', 'progressbar');
    bar.setAttr('aria-valuemin', '0');
    bar.setAttr('aria-valuemax', '100');
    const fill = bar.createDiv({ cls: 'vaultsync-bar-fill' });
    const note = this.contentEl.createEl('p', { cls: 'vaultsync-progress-note' });
    note.setAttr('aria-live', 'polite');
    const actions = this.contentEl.createDiv({ cls: 'vaultsync-actions' });
    actions.createDiv({ cls: 'vaultsync-grow' });
    const close = actions.createEl('button', { text: 'Run in background', type: 'button' });
    close.addEventListener('click', () => this.close());

    const update = (): void => {
      const { status, statusDetail, progress } = this.host;
      const done = status === 'idle';
      const value = done ? 100 : progress ? percent(progress.done, progress.total) : 0;
      percentEl.setText(`${value}%`);
      fill.style.width = `${value}%`;
      bar.setAttr('aria-valuenow', String(value));
      countEl.setText(
        progress
          ? `${progress.done.toLocaleString('en-US')} of ${plural(progress.total, 'file')}`
          : done
            ? 'nothing to download'
            : '',
      );
      note.toggleClass('is-bad', status === 'error');
      close.setText(done || status === 'error' || status === 'stopped' ? 'Close' : 'Run in background');
      close.toggleClass('mod-cta', done);
      if (status === 'error') note.setText(`Sync has stopped${statusDetail ? `: ${statusDetail}` : '.'}`);
      else if (status === 'stopped') note.setText('Sync is off.');
      else if (done) note.setText('Everything is up to date.');
      else if (status === 'offline') note.setText('Offline. Trying again shortly.');
      else if (status === 'connecting') note.setText('Connecting to the server…');
      else if (progress && progress.done < progress.total) note.setText('Downloading…');
      else note.setText("Checking this folder and sending what the vault doesn't have yet…");
    };
    update();
    this.unsubscribe = this.host.subscribe(update);
  }

  onClose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.contentEl.empty();
  }
}
