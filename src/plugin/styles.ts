// The plugin's styles. A release carries only main.js and manifest.json, so
// the styles are added to the page from code instead of a styles.css file.
// Every colour, radius and font comes from Obsidian's own variables, so the
// dialogs follow whatever theme the user has.

const STYLE_ID = 'vaultsync-styles';

const CSS = `
.modal.vaultsync-modal { width: 460px; max-width: 92vw; padding: var(--size-4-8, 32px); }
.vaultsync-steps { display: flex; align-items: center; gap: 10px; margin-bottom: var(--size-4-6, 24px);
  font-size: var(--font-ui-small); color: var(--text-faint); }
.vaultsync-steps .is-done { color: var(--text-muted); }
.vaultsync-steps .is-current { color: var(--text-accent); font-weight: var(--font-medium, 500); }
.vaultsync-step-line { width: 20px; height: 1px; background: var(--background-modifier-border); }
.vaultsync-title { margin: 0 0 6px; font-size: 1.6em; line-height: 1.2; font-weight: var(--font-bold, 700);
  color: var(--text-normal); }
.vaultsync-lead { margin: 0 0 var(--size-4-6, 24px); color: var(--text-muted); line-height: 1.45; }
.vaultsync-lead strong { color: var(--text-normal); }
.vaultsync-field { margin-bottom: 14px; }
.vaultsync-label { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 6px;
  font-size: var(--font-ui-small); color: var(--text-normal); }
.vaultsync-hint { color: var(--text-faint); font-size: var(--font-ui-smaller); }
.vaultsync-input { position: relative; }
.vaultsync-input input { width: 100%; height: 38px; }
.vaultsync-input input.vaultsync-mono, .vaultsync-mono { font-family: var(--font-monospace); }
.vaultsync-input.has-probe input { padding-right: 120px; }
.vaultsync-probe { position: absolute; right: 12px; top: 50%; transform: translateY(-50%); pointer-events: none;
  font-size: var(--font-ui-smaller); color: var(--text-faint); }
.vaultsync-probe.is-ok { color: var(--text-success); }
.vaultsync-probe.is-bad { color: var(--text-error); }
.vaultsync-error { min-height: 1.4em; margin: 6px 0; color: var(--text-error); font-size: var(--font-ui-small); }
.vaultsync-modal button.vaultsync-primary { width: 100%; height: 40px; margin-top: 4px; }
.vaultsync-note { margin: 12px 0 0; text-align: center; color: var(--text-faint);
  font-size: var(--font-ui-smaller); line-height: 1.4; }
.vaultsync-list { max-height: 42vh; overflow-y: auto; border: 1px solid var(--background-modifier-border);
  border-radius: var(--radius-m); }
.vaultsync-row { display: flex; align-items: center; gap: 12px; padding: 10px 14px; cursor: pointer;
  border-top: 1px solid var(--background-modifier-border); }
.vaultsync-row:first-child { border-top: none; }
.vaultsync-row:hover, .vaultsync-row.is-selected { background: var(--background-modifier-hover); }
.vaultsync-row input[type='radio'] { flex-shrink: 0; margin: 0; }
.vaultsync-row-main { flex: 1; min-width: 0; }
.vaultsync-row-name { color: var(--text-normal); font-weight: var(--font-medium, 500);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vaultsync-row-meta { color: var(--text-muted); font-size: var(--font-ui-smaller); }
.vaultsync-row-role { flex-shrink: 0; color: var(--text-muted); font-size: var(--font-ui-small); }
.vaultsync-empty { padding: 18px 14px; color: var(--text-muted); text-align: center;
  border: 1px solid var(--background-modifier-border); border-radius: var(--radius-m); }
.vaultsync-new { margin-top: 12px; }
.vaultsync-new .vaultsync-row { border: none; border-radius: var(--radius-m); color: var(--text-accent); }
.vaultsync-new .vaultsync-row-name { color: var(--text-accent); }
.vaultsync-new .vaultsync-field { margin: 8px 0 0; }
.vaultsync-actions { display: flex; align-items: center; gap: 10px; margin-top: 18px; }
.vaultsync-actions button { height: 40px; }
.vaultsync-actions .mod-cta { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vaultsync-actions .vaultsync-grow { flex: 1; color: var(--text-muted); font-size: var(--font-ui-small); }
.vaultsync-progress-head { display: flex; align-items: baseline; gap: 10px; margin-bottom: 8px; }
.vaultsync-percent { font-size: 2.4em; line-height: 1; font-weight: var(--font-bold, 700); color: var(--text-accent); }
.vaultsync-progress-count { color: var(--text-muted); }
.vaultsync-bar { height: 6px; border-radius: 3px; overflow: hidden; background: var(--background-modifier-border); }
.vaultsync-bar-fill { height: 100%; width: 0; border-radius: 3px; background: var(--interactive-accent);
  transition: width 150ms ease-out; }
.vaultsync-progress-note { min-height: 1.4em; margin: 12px 0 0; color: var(--text-muted);
  font-size: var(--font-ui-small); }
.vaultsync-progress-note.is-bad { color: var(--text-error); }
.vaultsync-value { color: var(--text-muted); text-align: right; }
.vaultsync-value strong { color: var(--text-normal); font-weight: var(--font-medium, 500); }
.vaultsync-dot::before { content: '●'; margin-right: 6px; font-size: 0.7em; vertical-align: middle; }
.vaultsync-value.is-ok { color: var(--text-success); }
.vaultsync-value.is-bad { color: var(--text-error); }
.status-bar-item.vaultsync-status.is-clickable { cursor: pointer; }
`;

export function injectStyles(doc: Document): void {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  doc.head.appendChild(style);
}

export function removeStyles(doc: Document): void {
  doc.getElementById(STYLE_ID)?.remove();
}
