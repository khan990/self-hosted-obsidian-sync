// How file paths are shown and found: display names, the kinds of document,
// conflict copies, the tree, and what a wikilink points to.

import type { RemoteFile } from '@vaultsync/core/remote-vault';

export const DRAWING_SUFFIX = '.excalidraw.md';

export type DocKind = 'note' | 'drawing' | 'image' | 'other';

const IMAGE_RE = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;
const NOTE_RE = /\.(md|markdown|txt)$/i;

/** A drawing, or a conflict copy of one: the copy's name has the conflict note before the last ending. */
const DRAWING_RE = /\.excalidraw( \(conflict [A-Za-z0-9_-]+ \d{8}-\d{6}\)(?: \d+)?)?\.md$/i;

export function kindOf(path: string): DocKind {
  if (DRAWING_RE.test(path)) return 'drawing';
  if (NOTE_RE.test(path)) return 'note';
  if (IMAGE_RE.test(path)) return 'image';
  return 'other';
}

export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export function folderOf(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash < 0 ? '' : path.slice(0, slash);
}

/** The name as the tree and the title show it: without `.md`, and without `.excalidraw.md` for a drawing. */
export function displayName(path: string): string {
  const name = baseName(path);
  const drawing = DRAWING_RE.exec(name);
  if (drawing) return name.slice(0, drawing.index) + (drawing[1] ?? '');
  return name.replace(/\.md$/i, '');
}

const CONFLICT_RE = / \(conflict [A-Za-z0-9_-]+ \d{8}-\d{6}\)(?: \d+)?(?=(\.[^./]+)*$)/;

/** For a conflict copy, the path of the file it is a copy of; otherwise null. */
export function conflictOf(path: string): string | null {
  const slash = path.lastIndexOf('/') + 1;
  const name = path.slice(slash);
  const match = CONFLICT_RE.exec(name);
  return match ? path.slice(0, slash) + name.slice(0, match.index) + name.slice(match.index + match[0].length) : null;
}

/** What the user typed as a name, as a vault path with the right ending. Null when it cannot be a path. */
export function pathFor(typed: string, kind: 'note' | 'drawing'): string | null {
  let name = typed.trim().replace(/^\/+|\/+$/g, '');
  if (!name) return null;
  name = name.replace(/\.excalidraw(\.md)?$/i, '').replace(/\.md$/i, '');
  const path = name + (kind === 'drawing' ? DRAWING_SUFFIX : '.md');
  const ok = path.split('/').every((seg) => seg.trim() !== '' && seg !== '.' && seg !== '..' && !seg.startsWith('.'));
  return ok && !path.includes('\\') && path.length <= 1024 ? path : null;
}

// ---------------------------------------------------------------- the tree

export interface TreeFile {
  type: 'file';
  path: string;
  name: string;
  kind: DocKind;
  /** How many conflict copies of this file exist. */
  conflicts: number;
}

export interface TreeFolder {
  type: 'folder';
  path: string;
  name: string;
  /** Every file below, at any depth. */
  count: number;
  children: TreeNode[];
}

export type TreeNode = TreeFile | TreeFolder;

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });

/** Folders before files, each alphabetical. Conflict copies are files like any other, and are counted on their original. */
export function buildTree(files: RemoteFile[]): TreeNode[] {
  const root: TreeFolder = { type: 'folder', path: '', name: '', count: 0, children: [] };
  const folders = new Map<string, TreeFolder>([['', root]]);
  const copies = new Map<string, number>();
  for (const file of files) {
    const original = conflictOf(file.path);
    if (original) copies.set(original, (copies.get(original) ?? 0) + 1);
  }
  const folder = (path: string): TreeFolder => {
    let found = folders.get(path);
    if (!found) {
      found = { type: 'folder', path, name: baseName(path), count: 0, children: [] };
      folders.set(path, found);
      folder(folderOf(path)).children.push(found);
    }
    return found;
  };
  for (const file of files) {
    folder(folderOf(file.path)).children.push({
      type: 'file',
      path: file.path,
      name: displayName(file.path),
      kind: kindOf(file.path),
      conflicts: copies.get(file.path) ?? 0,
    });
    for (let at = folderOf(file.path); ; at = folderOf(at)) {
      folder(at).count++;
      if (at === '') break;
    }
  }
  for (const each of folders.values()) {
    each.children.sort((a, b) => (a.type === b.type ? byName(a, b) : a.type === 'folder' ? -1 : 1));
  }
  return root.children;
}

// ---------------------------------------------------------------- links

/**
 * The file a wikilink target names, by Obsidian's basic rule: a target with a
 * folder matches a path (or its end); a bare name matches that file name
 * anywhere, the shortest path first. `.md` may be left out.
 */
export function resolveLink(target: string, files: RemoteFile[]): string | null {
  const wanted = target.split('#')[0].split('|')[0].trim().replace(/^\/+/, '');
  if (!wanted) return null;
  const lower = wanted.toLowerCase();
  const candidates = [lower, `${lower}.md`, `${lower}${DRAWING_SUFFIX}`];
  if (lower.endsWith('.excalidraw')) candidates.push(`${lower}.md`);
  let best: string | null = null;
  for (const file of files) {
    const path = file.path.toLowerCase();
    const hit = candidates.some((c) => path === c || path.endsWith(`/${c}`));
    if (hit && (best === null || file.path.length < best.length)) best = file.path;
  }
  return best;
}

export interface Wikilink {
  from: number;
  to: number;
  target: string;
  label: string;
  embed: boolean;
}

const WIKILINK_RE = /(!?)\[\[([^\[\]\n|]+)(?:\|([^\[\]\n]*))?\]\]/g;

/** Every `[[target]]`, `[[target|label]]` and `![[embed]]` in a text, with its position. */
export function findWikilinks(text: string, offset = 0): Wikilink[] {
  const out: Wikilink[] = [];
  for (const match of text.matchAll(WIKILINK_RE)) {
    const target = match[2].trim();
    out.push({
      from: offset + match.index,
      to: offset + match.index + match[0].length,
      target,
      label: (match[3] ?? '').trim() || displayName(target.split('#')[0]) || target,
      embed: match[1] === '!',
    });
  }
  return out;
}

// ---------------------------------------------------------------- text

export function wordCount(text: string): number {
  return text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}

/** "just now", "2 minutes ago", "yesterday", "3 days ago", then a date. */
export function relativeTime(then: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  return new Date(then).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** The smallest replacement that turns `before` into `after`: what differs between their common start and end. */
export function changedSpan(before: string, after: string): { from: number; to: number; insert: string } | null {
  if (before === after) return null;
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  let endBefore = before.length;
  let endAfter = after.length;
  while (endBefore > start && endAfter > start && before.charCodeAt(endBefore - 1) === after.charCodeAt(endAfter - 1)) {
    endBefore--;
    endAfter--;
  }
  return { from: start, to: endBefore, insert: after.slice(start, endAfter) };
}
