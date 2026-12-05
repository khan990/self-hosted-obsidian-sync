// Write mode: CodeMirror showing a note the way the design does. The document
// in the editor is always exactly the file's text. Formatting is drawn over
// it: headings in their sizes, Markdown markers hidden except on the line that
// holds the cursor (where they are dimmed), task items as checkboxes,
// wikilinks as links, and embeds as pictures.

import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { Annotation, Compartment, EditorState, StateEffect, StateField, Transaction } from '@codemirror/state';
import type { Extension, Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, keymap, placeholder } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { color, font } from '@vaultsync/ui/theme';
import { changedSpan, findWikilinks } from './names.ts';

export interface EditorHooks {
  /** The file a link target names, or null when there is none. */
  resolve(target: string): string | null;
  /** Follow a wikilink (Ctrl/⌘+click). */
  openLink(target: string): void;
  /** Follow an ordinary link. */
  openUrl(url: string): void;
  /** The picture for `![[target]]`, or null to leave the text as it is. The caller owns what is inside the element. */
  embed(target: string): HTMLElement | null;
  /** Called when an embed's element is no longer shown. */
  releaseEmbed(element: HTMLElement): void;
}

/** Marks a change that came from the server, so it is not saved back or put on the undo stack. */
const remote = Annotation.define<boolean>();

const MARK = '#A9A596';

// ---------------------------------------------------------------- widgets

class CheckboxWidget extends WidgetType {
  checked: boolean;
  /** Where `[ ]` or `[x]` is in the document. */
  at: number;

  constructor(checked: boolean, at: number) {
    super();
    this.checked = checked;
    this.at = at;
  }

  eq(other: CheckboxWidget): boolean {
    return other.checked === this.checked && other.at === this.at;
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('span');
    box.className = `cm-vs-checkbox${this.checked ? ' cm-vs-checked' : ''}`;
    box.setAttribute('role', 'checkbox');
    box.setAttribute('aria-checked', String(this.checked));
    if (this.checked) {
      box.innerHTML =
        '<svg width="11" height="11" viewBox="0 0 11 11" aria-hidden="true"><path d="m2.2 5.8 2.2 2.2 4.4-5" fill="none" stroke="#FBFAF6" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    }
    box.addEventListener('mousedown', (event) => {
      event.preventDefault();
      if (view.state.readOnly) return;
      view.dispatch({ changes: { from: this.at + 1, to: this.at + 2, insert: this.checked ? ' ' : 'x' } });
    });
    return box;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

class EmbedWidget extends WidgetType {
  target: string;
  hooks: EditorHooks;

  constructor(target: string, hooks: EditorHooks) {
    super();
    this.target = target;
    this.hooks = hooks;
  }

  eq(other: EmbedWidget): boolean {
    return other.target === this.target;
  }

  toDOM(): HTMLElement {
    const made = this.hooks.embed(this.target);
    if (made) {
      made.classList.add('cm-vs-embed');
      return made;
    }
    const plain = document.createElement('div');
    plain.className = 'cm-vs-embed-missing';
    plain.textContent = `![[${this.target}]]`;
    return plain;
  }

  destroy(dom: HTMLElement): void {
    this.hooks.releaseEmbed(dom);
  }

  ignoreEvent(): boolean {
    return false;
  }
}

class RemoteMarkerWidget extends WidgetType {
  label: string;

  constructor(label: string) {
    super();
    this.label = label;
  }

  eq(other: RemoteMarkerWidget): boolean {
    return other.label === this.label;
  }

  toDOM(): HTMLElement {
    const marker = document.createElement('span');
    marker.className = 'cm-vs-remote';
    const label = document.createElement('span');
    label.textContent = this.label;
    marker.appendChild(label);
    return marker;
  }
}

// ---------------------------------------------------------------- formatting

const hidden = Decoration.replace({});
const dim = Decoration.mark({ class: 'cm-vs-mark' });
const classOf = (name: string) => Decoration.mark({ class: name });
const lineOf = (name: string) => Decoration.line({ class: name });

const INLINE: Record<string, string> = {
  Emphasis: 'cm-vs-em',
  StrongEmphasis: 'cm-vs-strong',
  Strikethrough: 'cm-vs-strike',
  InlineCode: 'cm-vs-code',
};
const INLINE_MARKS = new Set(['EmphasisMark', 'StrikethroughMark']);

function build(state: EditorState, hooks: EditorHooks): DecorationSet {
  const out: Range<Decoration>[] = [];
  const doc = state.doc;
  const active = new Set<number>();
  for (const range of state.selection.ranges) {
    for (let n = doc.lineAt(range.from).number; n <= doc.lineAt(range.to).number; n++) active.add(n);
  }
  const isActive = (pos: number) => active.has(doc.lineAt(pos).number);
  /** Hidden away from the cursor, dimmed on its line. */
  const marker = (from: number, to: number) => {
    if (to > from) out.push((isActive(from) ? dim : hidden).range(from, to));
  };
  const code = new Set<number>();

  const tree = ensureSyntaxTree(state, doc.length, 100) ?? syntaxTree(state);
  tree.iterate({
    enter(node) {
      const { name, from, to } = node;
      const heading = /^ATXHeading([1-6])$/.exec(name);
      if (heading) {
        out.push(lineOf(`cm-vs-h cm-vs-h${heading[1]}`).range(doc.lineAt(from).from));
        return;
      }
      if (name === 'HeaderMark') {
        // With the space that follows it.
        const after = doc.sliceString(to, to + 1) === ' ' ? to + 1 : to;
        if (isActive(from)) out.push(dim.range(from, to));
        else out.push(hidden.range(from, after));
        return;
      }
      if (name === 'FencedCode' || name === 'CodeBlock') {
        for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) {
          code.add(n);
          out.push(lineOf('cm-vs-codeblock').range(doc.line(n).from));
        }
        return false;
      }
      if (name === 'Blockquote') {
        for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) out.push(lineOf('cm-vs-quote').range(doc.line(n).from));
        return;
      }
      if (name === 'QuoteMark' || name === 'ListMark') {
        out.push(dim.range(from, to));
        return;
      }
      if (name === 'HorizontalRule') {
        out.push(lineOf('cm-vs-rule').range(doc.lineAt(from).from));
        return;
      }
      if (name === 'Task') {
        const text = doc.sliceString(from, from + 3);
        const checked = /^\[[xX]\]$/.test(text);
        const line = doc.lineAt(from);
        if (checked) out.push(lineOf('cm-vs-done').range(line.from));
        out.push(lineOf('cm-vs-task').range(line.from));
        if (!active.has(line.number)) {
          // From the list bullet to the space after the brackets: one checkbox.
          const bullet = line.from + (/^\s*/.exec(line.text)?.[0].length ?? 0);
          const end = doc.sliceString(from + 3, from + 4) === ' ' ? from + 4 : from + 3;
          out.push(Decoration.replace({ widget: new CheckboxWidget(checked, from) }).range(bullet, end));
        } else {
          out.push(dim.range(from, from + 3));
        }
        return;
      }
      if (name in INLINE) {
        out.push(classOf(INLINE[name]).range(from, to));
        return;
      }
      if (INLINE_MARKS.has(name)) {
        marker(from, to);
        return;
      }
      if (name === 'CodeMark' && node.node.parent?.name === 'InlineCode') {
        marker(from, to);
        return;
      }
      if (name === 'Link') {
        const text = doc.sliceString(from, to);
        const split = text.lastIndexOf('](');
        if (text.startsWith('[') && split > 0 && text.endsWith(')')) {
          const url = text.slice(split + 2, -1).trim().split(/\s+/)[0];
          marker(from, from + 1);
          out.push(Decoration.mark({ class: 'cm-vs-link', attributes: { 'data-url': url } }).range(from + 1, from + split));
          marker(from + split, to);
        }
        return false;
      }
      return;
    },
  });

  // Wikilinks and embeds are not part of the Markdown grammar: found line by line.
  for (let n = 1; n <= doc.lines; n++) {
    if (code.has(n)) continue;
    const line = doc.line(n);
    if (!line.text.includes('[[')) continue;
    for (const link of findWikilinks(line.text, line.from)) {
      const onOwnLine = link.embed && line.text.trim() === doc.sliceString(link.from, link.to);
      if (onOwnLine && !active.has(n)) {
        out.push(Decoration.replace({ widget: new EmbedWidget(link.target, hooks), block: true }).range(line.from, line.to));
        continue;
      }
      const open = link.from + (link.embed ? 3 : 2);
      const raw = doc.sliceString(open, link.to - 2);
      const bar = raw.indexOf('|');
      const labelFrom = bar >= 0 ? open + bar + 1 : open;
      const resolved = hooks.resolve(link.target) !== null;
      marker(link.from, labelFrom);
      out.push(
        Decoration.mark({
          class: resolved ? 'cm-vs-wikilink' : 'cm-vs-wikilink cm-vs-unresolved',
          attributes: { 'data-target': link.target, title: resolved ? '' : 'No such note yet: Ctrl/⌘+click to create it' },
        }).range(labelFrom, link.to - 2),
      );
      marker(link.to - 2, link.to);
    }
  }
  return Decoration.set(out, true);
}

/** Tells the formatting that the set of files changed, so links are looked up again. */
export const filesChanged = StateEffect.define<null>();

function formatting(hooks: EditorHooks): Extension {
  return StateField.define<DecorationSet>({
    create: (state) => build(state, hooks),
    update(value, tr) {
      if (tr.docChanged || tr.selection || tr.effects.some((e) => e.is(filesChanged))) return build(tr.state, hooks);
      // The first pass may have run before the whole note was parsed.
      return syntaxTree(tr.state) !== syntaxTree(tr.startState) ? build(tr.state, hooks) : value;
    },
    provide: (field) => EditorView.decorations.from(field),
  });
}

// ---------------------------------------------------------------- the other device's marker

const setMarker = StateEffect.define<{ pos: number; label: string } | null>();

const markerField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    let next = value.map(tr.changes);
    for (const effect of tr.effects) {
      if (!effect.is(setMarker)) continue;
      next = effect.value
        ? Decoration.set([Decoration.widget({ widget: new RemoteMarkerWidget(effect.value.label), side: 1 }).range(effect.value.pos)])
        : Decoration.none;
    }
    // It points at somebody else's edit; it goes away as soon as the user types.
    if (tr.docChanged && !tr.annotation(remote) && next.size > 0) next = Decoration.none;
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

// ---------------------------------------------------------------- look

const look = EditorView.theme({
  '&': { color: color.ink, backgroundColor: 'transparent', fontFamily: font.serif, fontSize: '18px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: '30px', overflow: 'visible' },
  '.cm-content': { padding: '0 0 160px', caretColor: color.accent },
  '.cm-line': { padding: '0' },
  '.cm-cursor': { borderLeft: `2px solid ${color.accent}`, marginLeft: '-1px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { backgroundColor: 'rgba(141, 189, 179, 0.45)' },
  '.cm-placeholder': { color: color.faint, fontStyle: 'italic' },
  '.cm-vs-mark': { color: MARK, fontFamily: font.mono, fontSize: '0.86em' },
  '.cm-vs-h': { fontFamily: font.display, fontWeight: '600', color: color.ink },
  '.cm-vs-h1': { fontSize: '32px', lineHeight: '40px', letterSpacing: '-0.02em', paddingTop: '14px', paddingBottom: '10px' },
  '.cm-vs-h2': { fontSize: '26px', lineHeight: '32px', letterSpacing: '-0.015em', paddingTop: '12px', paddingBottom: '10px' },
  '.cm-vs-h3': { fontSize: '21px', lineHeight: '28px', letterSpacing: '-0.01em', paddingTop: '10px', paddingBottom: '6px' },
  '.cm-vs-h4, .cm-vs-h5, .cm-vs-h6': { fontSize: '18px', lineHeight: '26px', paddingTop: '8px', paddingBottom: '4px' },
  '.cm-vs-h .cm-vs-mark': { fontSize: '18px', fontWeight: '400', letterSpacing: '0', marginRight: '2px' },
  '.cm-vs-em': { fontStyle: 'italic' },
  '.cm-vs-strong': { fontWeight: '600' },
  '.cm-vs-strike': { textDecoration: 'line-through 1px', color: color.muted },
  '.cm-vs-code': { fontFamily: font.mono, fontSize: '15px', backgroundColor: color.ground, borderRadius: '4px', padding: '2px 4px' },
  '.cm-vs-codeblock': { fontFamily: font.mono, fontSize: '14px', lineHeight: '22px', backgroundColor: color.ground, padding: '0 14px' },
  '.cm-vs-quote': { color: color.inkSoft, borderLeft: `2px solid ${color.line}`, paddingLeft: '14px' },
  '.cm-vs-rule': { color: MARK },
  '.cm-vs-link, .cm-vs-wikilink': {
    color: color.accent,
    textDecoration: `underline 1px ${color.accentLight}`,
    textUnderlinePosition: 'from-font',
    cursor: 'pointer',
  },
  '.cm-vs-unresolved': { color: color.warning, textDecoration: `underline 1px dashed ${color.warning}` },
  '.cm-vs-checkbox': {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxSizing: 'border-box',
    width: '18px',
    height: '18px',
    marginRight: '12px',
    verticalAlign: '-3px',
    border: `1.5px solid ${MARK}`,
    borderRadius: '5px',
    cursor: 'pointer',
  },
  '.cm-vs-checked': { backgroundColor: color.accent, borderColor: color.accent },
  '.cm-vs-done': { color: color.muted, textDecoration: 'line-through 1px' },
  '.cm-vs-done .cm-vs-checkbox, .cm-vs-done .cm-vs-mark': { textDecoration: 'none', display: 'inline-flex' },
  '.cm-vs-task': { paddingBottom: '6px' },
  '.cm-vs-embed': { margin: '4px 0 12px', fontFamily: font.body },
  '.cm-vs-embed-missing': { color: color.muted, fontFamily: font.mono, fontSize: '14px' },
  // As in the design: a bar where the other device's edit ended, and its name beside it.
  '.cm-vs-remote': {
    display: 'inline-flex',
    alignItems: 'stretch',
    height: '24px',
    verticalAlign: '-6px',
    borderLeft: `2px solid ${color.warning}`,
    marginRight: '4px',
    pointerEvents: 'none',
  },
  '.cm-vs-remote > span': {
    display: 'flex',
    alignItems: 'center',
    margin: '2px 0',
    padding: '0 7px',
    whiteSpace: 'nowrap',
    backgroundColor: color.warning,
    color: color.surface,
    borderRadius: '0 4px 4px 0',
    fontFamily: font.mono,
    fontSize: '12px',
    lineHeight: '16px',
    fontWeight: '400',
    fontStyle: 'normal',
    letterSpacing: '0',
  },
});

// ---------------------------------------------------------------- the editor

export interface NoteEditor {
  view: EditorView;
  text(): string;
  /** Take over a version from the server, changing only what differs so the cursor and the scroll position stay. */
  replace(text: string): { from: number; to: number } | null;
  setReadOnly(readOnly: boolean): void;
  /** Show where another device's edit ended; null removes the marker. */
  mark(at: { pos: number; label: string } | null): void;
  /** The set of files changed: look links up again. */
  refreshLinks(): void;
  destroy(): void;
}

export function createNoteEditor(options: {
  parent: HTMLElement;
  doc: string;
  readOnly: boolean;
  hooks: EditorHooks;
  /** The user changed the text. Not called for changes taken over from the server. */
  onChange: () => void;
}): NoteEditor {
  const editable = new Compartment();
  const readOnlyOf = (readOnly: boolean) => [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)];

  const follow = EditorView.domEventHandlers({
    mousedown(event) {
      if (!(event.ctrlKey || event.metaKey)) return false;
      const el = (event.target as HTMLElement).closest<HTMLElement>('.cm-vs-wikilink, .cm-vs-link');
      if (!el) return false;
      event.preventDefault();
      if (el.dataset.target !== undefined) options.hooks.openLink(el.dataset.target);
      else if (el.dataset.url) options.hooks.openUrl(el.dataset.url);
      return true;
    },
  });

  const view = new EditorView({
    parent: options.parent,
    state: EditorState.create({
      doc: options.doc,
      extensions: [
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        markdown({ base: markdownLanguage }),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': 'Note text', spellcheck: 'true' }),
        placeholder('Start writing…'),
        editable.of(readOnlyOf(options.readOnly)),
        formatting(options.hooks),
        markerField,
        follow,
        look,
        EditorView.updateListener.of((update) => {
          if (update.docChanged && update.transactions.some((tr) => !tr.annotation(remote))) options.onChange();
        }),
      ],
    }),
  });

  return {
    view,
    text: () => view.state.doc.toString(),
    replace(text) {
      const span = changedSpan(view.state.doc.toString(), text);
      if (!span) return null;
      view.dispatch({
        changes: span,
        annotations: [remote.of(true), Transaction.addToHistory.of(false)],
      });
      return { from: span.from, to: span.from + span.insert.length };
    },
    setReadOnly: (readOnly) => view.dispatch({ effects: editable.reconfigure(readOnlyOf(readOnly)) }),
    mark: (at) => view.dispatch({ effects: setMarker.of(at && { pos: Math.min(at.pos, view.state.doc.length), label: at.label }) }),
    refreshLinks: () => view.dispatch({ effects: filesChanged.of(null) }),
    destroy: () => view.destroy(),
  };
}
