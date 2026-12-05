// Reading and writing drawings in the file format of the Obsidian Excalidraw
// plugin (`name.excalidraw.md`): a Markdown file with front matter, a list of
// the drawing's texts, and the scene as JSON in a code block, either plain
// (```json) or compressed (```compressed-json: LZ-String, base64, in lines).
//
// Saving changes two things only, the scene block and the "Text Elements"
// list, and leaves every other character of the file as it was.

import LZString from 'lz-string';

/** The part of an Excalidraw element this file needs to know about. Everything else is carried along untouched. */
export interface SceneElement {
  id: string;
  type: string;
  isDeleted?: boolean;
  text?: string;
  rawText?: string;
  originalText?: string;
  containerId?: string | null;
  boundElements?: { id: string; type: string }[] | null;
  [key: string]: unknown;
}

export interface Scene {
  type: string;
  version: number;
  source: string;
  elements: SceneElement[];
  appState: Record<string, unknown>;
  files: Record<string, unknown>;
}

export interface DrawingFile {
  scene: Scene;
  encoding: 'json' | 'compressed-json';
}

const BLOCK_RE = /(^|\n)(```|~~~)(compressed-json|json)[ \t]*\r?\n([\s\S]*?)\r?\n\2[ \t]*(?=\r?\n|$)/;
const DRAWING_HEADING_RE = /(^|\n)#{1,6}[ \t]+Drawing[ \t]*\r?\n/;
const TEXT_HEADING_RE = /(^|\n)#{1,6}[ \t]+Text Elements[ \t]*\r?\n/;
/** Lines of the compressed block, as the plugin writes them. */
const CHUNK = 256;
const SOURCE = 'https://github.com/zsviczian/obsidian-excalidraw-plugin';

/** Where the scene block is: the first json block after the "Drawing" heading, or the first one at all. */
function findBlock(text: string): { start: number; end: number; kind: 'json' | 'compressed-json'; body: string; fence: string } | null {
  const heading = DRAWING_HEADING_RE.exec(text);
  const from = heading ? heading.index : 0;
  const match = BLOCK_RE.exec(text.slice(from));
  if (!match) return null;
  const start = from + match.index + match[1].length;
  return { start, end: from + match.index + match[0].length, kind: match[3] as 'json' | 'compressed-json', body: match[4], fence: match[2] };
}

/** The drawing in a file, or null when the file is not one this editor can read. Never throws. */
export function parseDrawing(text: string): DrawingFile | null {
  const block = findBlock(text);
  if (!block) return null;
  try {
    const json = block.kind === 'json' ? block.body : LZString.decompressFromBase64(block.body.replace(/\s+/g, ''));
    if (!json) return null;
    const scene = JSON.parse(json) as Partial<Scene>;
    if (!scene || typeof scene !== 'object' || !Array.isArray(scene.elements)) return null;
    return {
      encoding: block.kind,
      scene: {
        type: typeof scene.type === 'string' ? scene.type : 'excalidraw',
        version: typeof scene.version === 'number' ? scene.version : 2,
        source: typeof scene.source === 'string' ? scene.source : SOURCE,
        elements: scene.elements,
        appState: scene.appState && typeof scene.appState === 'object' ? scene.appState : {},
        files: scene.files && typeof scene.files === 'object' ? scene.files : {},
      },
    };
  } catch {
    return null;
  }
}

function encode(scene: Scene, kind: 'json' | 'compressed-json'): string {
  if (kind === 'json') return JSON.stringify(scene, null, '\t');
  const packed = LZString.compressToBase64(JSON.stringify(scene));
  const lines: string[] = [];
  for (let at = 0; at < packed.length; at += CHUNK) lines.push(packed.slice(at, at + CHUNK));
  return lines.join('\n\n');
}

/**
 * The plugin refers to each text by a block id of exactly eight characters,
 * which it expects to be the element's id. Elements drawn in the browser have
 * longer ids, so those texts get a short id here, the same one every time.
 */
export function shortTextIds(elements: SceneElement[], known: Map<string, string>): SceneElement[] {
  const rename = new Map<string, string>();
  const taken = new Set(elements.map((el) => el.id));
  for (const el of elements) {
    if (el.type !== 'text' || el.id.length === 8) continue;
    let short = known.get(el.id);
    while (!short || (taken.has(short) && known.get(el.id) !== short)) short = randomId();
    known.set(el.id, short);
    taken.add(short);
    rename.set(el.id, short);
  }
  if (rename.size === 0) return elements;
  return elements.map((el) => {
    const id = rename.get(el.id) ?? el.id;
    const bound = el.boundElements?.some((b) => rename.has(b.id))
      ? el.boundElements.map((b) => (rename.has(b.id) ? { ...b, id: rename.get(b.id) as string } : b))
      : el.boundElements;
    return id === el.id && bound === el.boundElements ? el : { ...el, id, boundElements: bound };
  });
}

function randomId(): string {
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let id = '';
  for (const byte of bytes) id += alphabet[byte % alphabet.length];
  return id;
}

function textList(elements: SceneElement[]): string {
  let out = '';
  for (const el of elements) {
    if (el.type !== 'text' || el.isDeleted) continue;
    const text = el.rawText ?? el.originalText ?? el.text ?? '';
    out += `${text} ^${el.id}\n\n`;
  }
  return out;
}

/** Put the list of texts where the old one was: from its heading to the next heading or comment marker. */
function replaceTextList(text: string, list: string): string {
  const heading = TEXT_HEADING_RE.exec(text);
  if (!heading) return text;
  const bodyStart = heading.index + heading[0].length;
  const rest = text.slice(bodyStart);
  const next = /(^|\n)(#{1,6}[ \t]|%%)/.exec(rest);
  const bodyEnd = next ? bodyStart + next.index + next[1].length : text.length;
  return text.slice(0, bodyStart) + list + text.slice(bodyEnd);
}

/**
 * The file with a new scene. `original` is the file as it was read; its
 * encoding, front matter and every section other than the scene block and the
 * list of texts are kept exactly. Returns null when `original` has no scene block.
 */
export function serializeDrawing(original: string, scene: Scene): string | null {
  const block = findBlock(original);
  if (!block) return null;
  const body = encode(scene, block.kind);
  const withScene = `${original.slice(0, block.start)}${block.fence}${block.kind}\n${body}\n${block.fence}${original.slice(block.end)}`;
  return replaceTextList(withScene, textList(scene.elements));
}

/** A new drawing with nothing on it, as the plugin would create it with compression on. */
export function emptyDrawing(): string {
  const scene: Scene = {
    type: 'excalidraw',
    version: 2,
    source: SOURCE,
    elements: [],
    appState: { gridSize: null, viewBackgroundColor: '#ffffff' },
    files: {},
  };
  return [
    '---',
    '',
    'excalidraw-plugin: parsed',
    'tags: [excalidraw]',
    '',
    '---',
    "==⚠  Switch to EXCALIDRAW VIEW in the MORE OPTIONS menu of this document. ⚠== You can decompress Drawing data with the command palette: 'Decompress current Excalidraw file'. For more info check in plugin settings under 'Saving'",
    '',
    '',
    '# Excalidraw Data',
    '',
    '## Text Elements',
    '%%',
    '## Drawing',
    '```compressed-json',
    encode(scene, 'compressed-json'),
    '```',
    '%%',
    '',
  ].join('\n');
}

/** How many things are on the drawing. */
export function elementCount(scene: Scene): number {
  return scene.elements.filter((el) => !el.isDeleted).length;
}
