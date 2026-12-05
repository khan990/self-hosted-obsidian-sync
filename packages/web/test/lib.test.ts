// The parts of the web editor that are plain functions: the drawing file
// format, and how paths become names, a tree and link targets.
//
// The drawing fixtures here are written from the documented layout of the
// Obsidian Excalidraw plugin's files. Files saved by Obsidian itself belong in
// test/fixtures/ (see the change's tasks); they are picked up when present.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import * as nodePath from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';
import { elementCount, emptyDrawing, parseDrawing, serializeDrawing, shortTextIds } from '../src/lib/excalidraw-file.ts';
import type { Scene, SceneElement } from '../src/lib/excalidraw-file.ts';
import { buildTree, changedSpan, conflictOf, displayName, findWikilinks, kindOf, pathFor, relativeTime, resolveLink, wordCount } from '../src/lib/names.ts';

const FIXTURES = nodePath.join(nodePath.dirname(fileURLToPath(import.meta.url)), 'fixtures');

const element = (id: string, type: string, extra: Partial<SceneElement> = {}): SceneElement => ({ id, type, x: 0, y: 0, version: 1, isDeleted: false, ...extra });
const scene: Scene = {
  type: 'excalidraw',
  version: 2,
  source: 'https://github.com/zsviczian/obsidian-excalidraw-plugin/releases/tag/2.8.0',
  elements: [
    element('rect0001', 'rectangle', { boundElements: [{ id: 'text0001', type: 'text' }] }),
    element('text0001', 'text', { text: 'Sync server', rawText: 'Sync server', containerId: 'rect0001' }),
  ],
  appState: { gridSize: null, viewBackgroundColor: '#ffffff' },
  files: { abc: { mimeType: 'image/png', id: 'abc', dataURL: 'data:image/png;base64,AAAA' } },
};

function file(kind: 'json' | 'compressed-json', body: string): string {
  return [
    '---',
    '',
    'excalidraw-plugin: parsed',
    'tags: [excalidraw]',
    'custom-key: kept',
    '',
    '---',
    '==⚠  Switch to EXCALIDRAW VIEW in the MORE OPTIONS menu of this document. ⚠==',
    '',
    '',
    '# Excalidraw Data',
    '',
    '## Text Elements',
    'Sync server ^text0001',
    '',
    '## Embedded Files',
    'abc: [[Attachments/picture.png]]',
    '',
    '%%',
    '## Drawing',
    '```' + kind,
    body,
    '```',
    '%%',
    '',
  ].join('\n');
}
const plain = file('json', JSON.stringify(scene, null, '\t'));
const packed = file('compressed-json', (LZString.compressToBase64(JSON.stringify(scene)).match(/.{1,256}/g) as string[]).join('\n\n'));

// ---------------------------------------------------------------- drawings

test('a drawing is read from the plain and from the compressed encoding', () => {
  for (const [text, encoding] of [[plain, 'json'], [packed, 'compressed-json']] as const) {
    const drawing = parseDrawing(text);
    assert.ok(drawing, encoding);
    assert.equal(drawing.encoding, encoding);
    assert.deepEqual(drawing.scene, scene);
    assert.equal(elementCount(drawing.scene), 2);
  }
});

test('saving an unchanged scene gives back the same file, character for character', () => {
  for (const text of [plain, packed]) {
    assert.equal(serializeDrawing(text, (parseDrawing(text) as { scene: Scene }).scene), text);
  }
});

test('saving changes the scene and the list of texts, and nothing else', () => {
  for (const text of [plain, packed]) {
    const drawing = parseDrawing(text) as { scene: Scene; encoding: string };
    const next: Scene = {
      ...drawing.scene,
      elements: [
        ...drawing.scene.elements,
        element('rect0002', 'rectangle'),
        element('text0002', 'text', { text: 'Logger A', rawText: 'Logger A' }),
        element('text0003', 'text', { text: 'gone', isDeleted: true }),
      ],
    };
    const saved = serializeDrawing(text, next) as string;
    const again = parseDrawing(saved);
    assert.ok(again);
    assert.equal(again.encoding, drawing.encoding, 'the encoding the file already used');
    assert.deepEqual(again.scene, next);
    assert.match(saved, /## Text Elements\nSync server \^text0001\n\nLogger A \^text0002\n\n## Embedded Files\n/);
    assert.ok(!saved.includes('gone ^'), 'a deleted text is not listed');
    // Everything outside the two rewritten parts is identical.
    const outside = (whole: string) => whole.replace(/## Text Elements\n[\s\S]*?(?=## Embedded Files)/, '').replace(/```(compressed-)?json\n[\s\S]*?\n```/, '');
    assert.equal(outside(saved), outside(text));
    assert.ok(saved.includes('custom-key: kept'));
    assert.ok(saved.includes('abc: [[Attachments/picture.png]]'));
  }
});

test('a file without a readable scene is not a drawing, and is never rewritten as one', () => {
  const damaged = packed.replace(/```compressed-json\n[\s\S]{40}/, '```compressed-json\n@@@@ not base64 @@@@');
  for (const text of ['', 'Just a note.\n', '```json\n{"no": "elements"}\n```\n', '```json\n{ broken\n```\n', damaged]) {
    assert.equal(parseDrawing(text), null);
  }
  assert.equal(serializeDrawing('Just a note.\n', scene), null);
});

test('a new drawing is empty, compressed, and reads back', () => {
  const text = emptyDrawing();
  const drawing = parseDrawing(text);
  assert.ok(drawing);
  assert.equal(drawing.encoding, 'compressed-json');
  assert.deepEqual(drawing.scene.elements, []);
  assert.match(text, /^---\n\nexcalidraw-plugin: parsed\n/);
  assert.match(text, /## Text Elements\n%%\n## Drawing\n```compressed-json\n/);
  // And it can be saved into like any other.
  const saved = serializeDrawing(text, { ...drawing.scene, elements: [element('text0009', 'text', { text: 'Hello', rawText: 'Hello' })] }) as string;
  assert.match(saved, /## Text Elements\nHello \^text0009\n\n%%\n## Drawing\n/);
  assert.equal(parseDrawing(saved)?.scene.elements.length, 1);
});

test('texts drawn in the browser get the eight-character ids the plugin expects, the same ones every time', () => {
  const long = 'kYt3Vq0mZp2Xw8Lr5NcJd';
  const elements = [
    element('box-with-a-long-id-000', 'rectangle', { boundElements: [{ id: long, type: 'text' }] }),
    element(long, 'text', { text: 'New', containerId: 'box-with-a-long-id-000' }),
    element('text0001', 'text', { text: 'Old' }),
  ];
  const known = new Map<string, string>();
  const first = shortTextIds(elements, known);
  const short = first[1].id;
  assert.equal(short.length, 8);
  assert.notEqual(short, 'text0001');
  assert.deepEqual(first[0].boundElements, [{ id: short, type: 'text' }], 'what points at the text follows it');
  assert.equal(first[0].id, 'box-with-a-long-id-000', 'only texts are renamed');
  assert.equal(first[2], elements[2], 'an id that is already short is left alone');
  assert.equal(shortTextIds(elements, known)[1].id, short, 'the next save uses the same id');
  assert.equal(elements[1].id, long, 'the canvas keeps its own');
});

test('drawings saved by Obsidian are read and written back unchanged', { skip: !existsSync(FIXTURES) && 'no fixtures from Obsidian yet (task 6.1)' }, () => {
  for (const name of readdirSync(FIXTURES).filter((f) => f.endsWith('.excalidraw.md'))) {
    const text = readFileSync(nodePath.join(FIXTURES, name), 'utf8');
    const drawing = parseDrawing(text);
    assert.ok(drawing, name);
    assert.equal(serializeDrawing(text, drawing.scene), text, name);
  }
});

// ---------------------------------------------------------------- names, tree, links

const files = (...paths: string[]) => paths.map((path, i) => ({ path, hash: 'h', size: 1, mtime: i, device: 'd', seq: i }));

test('names, kinds and conflict copies', () => {
  assert.equal(displayName('Projects/Field notes.md'), 'Field notes');
  assert.equal(displayName('Projects/Architecture.excalidraw.md'), 'Architecture');
  assert.equal(displayName('img/pic.png'), 'pic.png');
  assert.deepEqual(['a.md', 'a.excalidraw.md', 'a.PNG', 'a.pdf', 'a.txt'].map(kindOf), ['note', 'drawing', 'image', 'other', 'note']);
  // The copy of a drawing is still a drawing, though its name no longer ends in .excalidraw.md.
  assert.equal(kindOf('Sketch.excalidraw (conflict web 20261205-101530).md'), 'drawing');
  assert.equal(conflictOf('Sketch.excalidraw (conflict web 20261205-101530).md'), 'Sketch.excalidraw.md');
  assert.equal(conflictOf('a/Reading list (conflict mira-iphone 20261205-101530).md'), 'a/Reading list.md');
  assert.equal(conflictOf('a/Reading list (conflict web 20261205-101530) 2.md'), 'a/Reading list.md');
  assert.equal(conflictOf('a/Reading list.md'), null);
  assert.equal(conflictOf('Notes (conflict of interest).md'), null);
});

test('what is typed as a name becomes a path with the right ending, or is refused', () => {
  assert.equal(pathFor(' Projects/Ideas ', 'note'), 'Projects/Ideas.md');
  assert.equal(pathFor('Ideas.md', 'note'), 'Ideas.md');
  assert.equal(pathFor('Sketch', 'drawing'), 'Sketch.excalidraw.md');
  assert.equal(pathFor('Sketch.excalidraw', 'drawing'), 'Sketch.excalidraw.md');
  for (const bad of ['', '   ', '/', '../x', 'a/../b', '.hidden/x', 'a//b', 'a\\b']) assert.equal(pathFor(bad, 'note'), null, bad);
});

test('the tree puts folders first, counts what a folder holds, and counts conflict copies on their original', () => {
  const tree = buildTree(
    files('Inbox.md', 'Projects/b.md', 'Projects/a.excalidraw.md', 'Journal/2026/x.md', 'Journal/y.md', 'Reading list.md', 'Reading list (conflict web 20261205-101530).md'),
  );
  assert.deepEqual(tree.map((n) => `${n.type}:${n.name}`), ['folder:Journal', 'folder:Projects', 'file:Inbox', 'file:Reading list', 'file:Reading list (conflict web 20261205-101530)']);
  const journal = tree[0];
  assert.ok(journal.type === 'folder');
  assert.equal(journal.count, 2);
  assert.deepEqual(journal.children.map((n) => n.name), ['2026', 'y']);
  const projects = tree[1];
  assert.ok(projects.type === 'folder');
  assert.deepEqual(projects.children.map((n) => (n.type === 'file' ? `${n.name}:${n.kind}` : '')), ['a:drawing', 'b:note']);
  const list = tree[3];
  assert.ok(list.type === 'file');
  assert.equal(list.conflicts, 1);
});

test('a wikilink names a note by file name, the shortest path first, or by its path', () => {
  const all = files('Archive/Old/Sync engine design.md', 'Projects/Sync engine design.md', 'Projects/Architecture.excalidraw.md', 'img/chart.png');
  assert.equal(resolveLink('Sync engine design', all), 'Projects/Sync engine design.md');
  assert.equal(resolveLink('sync ENGINE design', all), 'Projects/Sync engine design.md');
  assert.equal(resolveLink('Old/Sync engine design', all), 'Archive/Old/Sync engine design.md');
  assert.equal(resolveLink('Sync engine design#Heading', all), 'Projects/Sync engine design.md');
  assert.equal(resolveLink('Architecture.excalidraw', all), 'Projects/Architecture.excalidraw.md');
  assert.equal(resolveLink('Architecture', all), 'Projects/Architecture.excalidraw.md');
  assert.equal(resolveLink('img/chart.png', all), 'img/chart.png');
  assert.equal(resolveLink('Not written yet', all), null);

  assert.deepEqual(
    findWikilinks('See [[Sync engine design]] and [[Projects/Plan|the plan]], with ![[Architecture.excalidraw]].').map((l) => [l.target, l.label, l.embed]),
    [['Sync engine design', 'Sync engine design', false], ['Projects/Plan', 'the plan', false], ['Architecture.excalidraw', 'Architecture.excalidraw', true]],
  );
});

test('word count, relative time, and the smallest change between two texts', () => {
  assert.equal(wordCount("Both loggers keep writing; it's 3 o'clock.\n- [ ] one-two"), 8);
  const now = Date.UTC(2026, 11, 5, 12);
  assert.equal(relativeTime(now - 10_000, now), 'just now');
  assert.equal(relativeTime(now - 120_000, now), '2 minutes ago');
  assert.equal(relativeTime(now - 26 * 3_600_000, now), 'yesterday');
  assert.equal(relativeTime(now - 3 * 86_400_000, now), '3 days ago');

  assert.equal(changedSpan('same', 'same'), null);
  assert.deepEqual(changedSpan('one two three', 'one 2 three'), { from: 4, to: 7, insert: '2' });
  assert.deepEqual(changedSpan('abc', 'abcd'), { from: 3, to: 3, insert: 'd' });
  assert.deepEqual(changedSpan('aaa', 'aa'), { from: 2, to: 3, insert: '' });
});
