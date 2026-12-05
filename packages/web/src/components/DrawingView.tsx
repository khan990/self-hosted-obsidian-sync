// A drawing: Excalidraw's own canvas inside the editor's frame, as in the
// design "Editor / 2 Drawing". The file stays in the format of the Obsidian
// Excalidraw plugin, and only its scene and its list of texts are rewritten.

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Box from '@mui/material/Box';
import { decodeText } from '@vaultsync/core/merge';
import type { Head } from '@vaultsync/core/protocol';
import { color, font } from '@vaultsync/ui/theme';
import { elementCount, parseDrawing, serializeDrawing, shortTextIds } from '../lib/excalidraw-file.ts';
import type { Scene, SceneElement } from '../lib/excalidraw-file.ts';
import { displayName } from '../lib/names.ts';
import { useNav } from '../lib/nav.tsx';
import { Saver } from '../lib/save.ts';
import type { SaveState } from '../lib/save.ts';
import { useVault } from '../lib/vault.tsx';
import { Activity, Blank, DocFrame, ModeSwitch, Notice } from './DocFrame.tsx';
import { useExcalidrawAssets } from './Embeds.tsx';

// The canvas is large and needs a browser: loaded when a drawing is opened.
const Canvas = dynamic(() => import('./ExcalidrawCanvas.tsx'), {
  ssr: false,
  loading: () => <Box sx={{ m: 'auto', color: color.muted, fontSize: 13 }}>Loading the canvas…</Box>,
});

/** What the canvas hands back, kept loosely typed: it is carried into the file as it is. */
export interface CanvasApi {
  getSceneElements(): readonly SceneElement[];
  getAppState(): Record<string, unknown>;
  getFiles(): Record<string, unknown>;
  updateScene(scene: { elements: readonly SceneElement[] }): void;
}

const MODES = ['Draw', 'View'] as const;
const encode = (text: string) => new TextEncoder().encode(text);
const ACTIVITY_MS = 10_000;

export function DrawingView(props: { path: string; onUnreadable: () => void; onSave: (state: SaveState, detail?: string) => void }) {
  useExcalidrawAssets();
  const { path, onSave, onUnreadable } = props;
  const vault = useVault();
  const nav = useNav();
  const { remote } = vault;

  const [loaded, setLoaded] = useState<'loading' | 'ready' | 'missing'>('loading');
  const [mode, setMode] = useState<(typeof MODES)[number]>('Draw');
  const [scene, setScene] = useState<Scene | null>(null);
  const [count, setCount] = useState(0);
  const [saved, setSaved] = useState<SaveState>('saved');
  const [device, setDevice] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const api = useRef<CanvasApi | null>(null);
  const saver = useRef<Saver | null>(null);
  /** The file as last read or written: what the next save keeps everything else of. */
  const fileText = useRef('');
  const original = useRef<Scene | null>(null);
  const ids = useRef(new Map<string, string>());
  /** The version of the scene that is on the server, so that looking around is not a change. */
  const version = useRef<number | null>(null);
  const quiet = useRef<ReturnType<typeof setTimeout> | null>(null);

  const sceneVersion = (elements: readonly SceneElement[]) => elements.reduce((sum, el) => sum + (typeof el.version === 'number' ? el.version : 0), elements.length);

  const serialize = useCallback((): Uint8Array => {
    const base = original.current as Scene;
    const canvas = api.current;
    if (!canvas) return encode(fileText.current);
    const state = canvas.getAppState();
    const next: Scene = {
      ...base,
      elements: shortTextIds(canvas.getSceneElements().filter((el) => !el.isDeleted), ids.current),
      appState: { ...base.appState, viewBackgroundColor: state.viewBackgroundColor ?? base.appState.viewBackgroundColor, gridSize: state.gridSize ?? base.appState.gridSize ?? null },
      // Pictures already in the drawing are kept; the canvas may know some the file did not list yet.
      files: { ...base.files, ...canvas.getFiles() },
    };
    const text = serializeDrawing(fileText.current, next);
    if (text === null) return encode(fileText.current);
    fileText.current = text;
    return encode(text);
  }, []);

  /** Show the server's version when nothing here is unsaved. */
  const pull = useCallback(
    async (who?: string) => {
      const file = remote?.file(path);
      const save = saver.current;
      if (!remote || !file || !save || save.busy || file.hash === save.baseHash) return;
      const read = await remote.read(path).catch(() => null);
      const text = read && decodeText(read.data);
      const drawing = text ? parseDrawing(text) : null;
      if (!read || !text || save.busy) return;
      if (!drawing) return onUnreadable();
      fileText.current = text;
      original.current = drawing.scene;
      version.current = null;
      api.current?.updateScene({ elements: drawing.scene.elements });
      setCount(elementCount(drawing.scene));
      save.rebase(read.hash);
      if (who) {
        setDevice(who);
        if (quiet.current) clearTimeout(quiet.current);
        quiet.current = setTimeout(() => setDevice(null), ACTIVITY_MS);
      }
    },
    [remote, path, onUnreadable],
  );

  useEffect(() => {
    if (!remote) return;
    let current = true;
    setLoaded('loading');
    setScene(null);
    setNotice(null);
    api.current = null;
    ids.current = new Map();
    remote.read(path).then(
      (read) => {
        if (!current) return;
        const text = decodeText(read.data);
        const drawing = text ? parseDrawing(text) : null;
        // Not a drawing this editor can read: it is shown as the text it is, and never rewritten as a drawing.
        if (!text || !drawing) return onUnreadable();
        fileText.current = text;
        original.current = drawing.scene;
        version.current = null;
        setCount(elementCount(drawing.scene));
        setScene(drawing.scene);
        saver.current = new Saver({
          vault: remote,
          // A drawing's lines cannot be combined one by one: on a clash both drawings are kept.
          merge: false,
          path,
          base: read.hash,
          content: serialize,
          onState: (state, detail) => {
            setSaved(state);
            onSave(state, detail);
            if (state === 'saved') void pull();
          },
          onResult: (result) => {
            if (result.kind !== 'conflict') return;
            const theirs = parseDrawing(decodeText(result.data) ?? '');
            if (!theirs) return onUnreadable();
            fileText.current = decodeText(result.data) as string;
            original.current = theirs.scene;
            version.current = null;
            api.current?.updateScene({ elements: theirs.scene.elements });
            setCount(elementCount(theirs.scene));
            setNotice(`Another device changed this drawing at the same time. Its version is shown here, and yours was kept as “${displayName(result.copy)}”.`);
          },
          onRefused: (error) => setNotice(error.kind === 'read-only' ? 'You can no longer change this vault.' : null),
        });
        vault.markRead(path);
        setLoaded('ready');
      },
      () => current && setLoaded('missing'),
    );
    const release = nav.guard(
      async () => saver.current?.flush(),
      () => saver.current?.busy ?? false,
    );
    return () => {
      current = false;
      release();
      saver.current?.stop();
      saver.current = null;
      if (quiet.current) clearTimeout(quiet.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remote, path]);

  useEffect(() => {
    if (vault.writable && saver.current?.busy) saver.current.changed();
    if (vault.writable) void pull();
  }, [vault.writable, loaded, pull]);

  useEffect(
    () =>
      vault.onChange((head: Head) => {
        if (head.path !== path) return;
        vault.markRead(path);
        if (head.hash === null) return setNotice('This drawing was deleted on another device. If you keep drawing, it is created again.');
        void pull(head.device);
      }),
    [vault, path, pull],
  );

  const onApi = useCallback((made: CanvasApi) => {
    api.current = made;
  }, []);

  const onChange = useCallback((all: readonly SceneElement[]) => {
    const elements = all.filter((el) => !el.isDeleted);
    const now = sceneVersion(elements);
    setCount(elements.length);
    // The first call after a scene was put on the canvas describes that scene: nothing to save.
    // Selecting, panning and zooming call this too; only a changed scene is saved.
    const before = version.current;
    version.current = now;
    if (before !== null && now !== before) saver.current?.changed();
  }, []);

  if (loaded === 'missing') {
    return <Blank title="This drawing is not in the vault">It may have been renamed or deleted on another device. Choose another from the list.</Blank>;
  }

  const viewOnly = mode === 'View' || !vault.writable;
  const state = saved === 'saved' ? 'Saved' : saved === 'error' ? 'Not saved yet' : 'Saving…';
  return (
    <DocFrame
      path={path}
      status={
        <>
          <Activity device={device} />
          <Box role="status" sx={{ color: color.muted, fontSize: 13, lineHeight: '16px', whiteSpace: 'nowrap' }}>
            <Box component="span" sx={{ color: saved === 'error' ? color.warning : color.ink, fontWeight: 500 }}>
              {state}
            </Box>
            {' · opens in Obsidian as '}
            <Box component="span" sx={{ fontFamily: font.mono, fontSize: 12 }}>
              .excalidraw.md
            </Box>
          </Box>
        </>
      }
      right={<ModeSwitch modes={MODES} mode={viewOnly ? 'View' : mode} onMode={setMode} />}
      notice={notice && <Notice onClose={() => setNotice(null)}>{notice}</Notice>}
    >
      <Box sx={{ flex: '1 1 0', minHeight: 0, display: 'flex', position: 'relative', bgcolor: '#FFFFFF' }}>
        {scene && <Canvas key={path} scene={scene} viewOnly={viewOnly} onApi={onApi} onChange={onChange} />}
      </Box>
      <Box sx={{ height: 36, flexShrink: 0, display: 'flex', alignItems: 'center', px: '28px', borderTop: `1px solid ${color.selected}`, color: color.muted, fontFamily: font.mono, fontSize: 12, lineHeight: '16px' }}>
        {count} {count === 1 ? 'element' : 'elements'}
      </Box>
    </DocFrame>
  );
}
