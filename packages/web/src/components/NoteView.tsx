// A note: Write mode (CodeMirror) and Read mode, saving as the user types, and
// taking over what other devices change while it is open.

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Box from '@mui/material/Box';
import { conflictPath } from '@vaultsync/core/engine';
import { decodeText, mergeText } from '@vaultsync/core/merge';
import type { Head } from '@vaultsync/core/protocol';
import type { WriteResult } from '@vaultsync/core/remote-vault';
import { color, font } from '@vaultsync/ui/theme';
import { useActions } from '../lib/actions.tsx';
import { createNoteEditor } from '../lib/markdown-editor.ts';
import type { NoteEditor } from '../lib/markdown-editor.ts';
import { displayName, relativeTime, resolveLink, wordCount } from '../lib/names.ts';
import { useNav } from '../lib/nav.tsx';
import { Saver } from '../lib/save.ts';
import type { SaveState } from '../lib/save.ts';
import { useVault } from '../lib/vault.tsx';
import { Activity, Blank, DocFrame, ModeSwitch, Notice } from './DocFrame.tsx';
import { Embed } from './Embeds.tsx';
import { Reader } from './Reader.tsx';

const encode = (text: string) => new TextEncoder().encode(text);
const MODES = ['Write', 'Read'] as const;
/** How long "… is editing" and the marker stay after another device's last change. */
const ACTIVITY_MS = 10_000;

export function NoteView(props: { path: string; notice?: string; onSave: (state: SaveState, detail?: string) => void }) {
  const { path, onSave } = props;
  const vault = useVault();
  const nav = useNav();
  const actions = useActions();
  const { remote } = vault;

  const [loaded, setLoaded] = useState<'loading' | 'ready' | 'missing' | 'binary'>('loading');
  const [mode, setMode] = useState<(typeof MODES)[number]>('Write');
  const [text, setText] = useState('');
  const [device, setDevice] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(props.notice ?? null);
  const [embeds, setEmbeds] = useState<ReadonlyMap<HTMLElement, string>>(new Map());

  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<NoteEditor | null>(null);
  const saver = useRef<Saver | null>(null);
  const initial = useRef('');
  const quiet = useRef<ReturnType<typeof setTimeout> | null>(null);
  // What the editor's callbacks need, as it is now.
  const live = useRef({ files: vault.files, nav, actions });
  live.current = { files: vault.files, nav, actions };

  const follow = useCallback((target: string) => {
    const found = resolveLink(target, live.current.files);
    if (found) void live.current.nav.openFile(found);
    else live.current.actions.askNew('note', '', target.split('#')[0].split('|')[0].trim());
  }, []);

  /** Another device edited this note: say who, and for how long. */
  const noteActivity = useCallback((who: string, at: number | null) => {
    setDevice(who);
    if (at !== null) editor.current?.mark({ pos: at, label: who });
    if (quiet.current) clearTimeout(quiet.current);
    quiet.current = setTimeout(() => {
      setDevice(null);
      editor.current?.mark(null);
    }, ACTIVITY_MS);
  }, []);

  /** Bring the editor in line with the server when nothing here is unsaved. */
  const pull = useCallback(
    async (who?: string) => {
      const file = remote?.file(path);
      const save = saver.current;
      if (!remote || !file || !save || !editor.current || save.busy || file.hash === save.baseHash) return;
      const read = await remote.read(path).catch(() => null);
      const next = read && decodeText(read.data);
      // Typed in the meantime: the next save merges instead.
      if (!read || next === null || save.busy || !editor.current) return;
      const span = editor.current.replace(next);
      save.rebase(read.hash);
      setText(next);
      if (who) noteActivity(who, span ? span.to : null);
    },
    [remote, path, noteActivity],
  );

  /** The answer to a write that met another device's change. */
  const settle = useCallback(
    async (result: WriteResult, sent: Uint8Array) => {
      const view = editor.current;
      if (result.kind === 'saved' || !view || !remote) return;
      const theirs = decodeText(result.data) ?? '';
      const sentText = decodeText(sent) ?? '';
      const current = view.text();
      let next = theirs;
      if (current !== sentText) {
        // More was typed while the write was on its way: carry it over onto the new text.
        const carried = mergeText(sentText, current, theirs);
        if (carried !== null) next = carried;
        else {
          const copy = conflictPath(path, 'web');
          await remote.create(copy, encode(current)).catch(() => {});
          setNotice(`What you typed just now overlapped with another device's change. Your text was kept as “${displayName(copy)}”.`);
        }
      }
      view.replace(next);
      setText(next);
      if (next !== theirs) saver.current?.changed();
      if (result.kind === 'conflict') {
        setNotice(`Another device changed the same lines. Its version is shown here, and yours was kept as “${displayName(result.copy)}”.`);
      }
    },
    [remote, path],
  );

  // Load the note, and start saving it.
  useEffect(() => {
    if (!remote) return;
    let current = true;
    setLoaded('loading');
    setDevice(null);
    setNotice(props.notice ?? null);
    remote.read(path).then(
      (read) => {
        if (!current) return;
        const content = decodeText(read.data);
        if (content === null) return setLoaded('binary');
        initial.current = content;
        setText(content);
        saver.current = new Saver({
          vault: remote,
          path,
          base: read.hash,
          content: () => encode(editor.current?.text() ?? initial.current),
          onState: (state, detail) => {
            onSave(state, detail);
            if (state === 'saved') void pull();
          },
          onResult: settle,
          onRefused: (error) => setNotice(error.kind === 'read-only' ? 'You can no longer change this vault. Your text is still here; copy it if you need it.' : null),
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
    // The note is loaded once per path and connection; the callbacks read what is current through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remote, path]);

  // The editor itself, once there is text to put in it.
  useEffect(() => {
    if (loaded !== 'ready' || !host.current) return;
    const made = createNoteEditor({
      parent: host.current,
      doc: initial.current,
      readOnly: !vault.writable,
      hooks: {
        resolve: (target) => resolveLink(target, live.current.files),
        openLink: follow,
        openUrl: (url) => window.open(url, '_blank', 'noopener,noreferrer'),
        embed(target) {
          const element = document.createElement('div');
          // Not during the editor's own update.
          queueMicrotask(() => setEmbeds((before) => new Map(before).set(element, target)));
          return element;
        },
        releaseEmbed(element) {
          queueMicrotask(() =>
            setEmbeds((before) => {
              if (!before.has(element)) return before;
              const next = new Map(before);
              next.delete(element);
              return next;
            }),
          );
        },
      },
      onChange: () => {
        setText(made.text());
        saver.current?.changed();
      },
    });
    editor.current = made;
    return () => {
      editor.current = null;
      made.destroy();
      setEmbeds(new Map());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, path]);

  useEffect(() => {
    editor.current?.setReadOnly(!vault.writable);
    // Back online with something unsaved: try again now.
    if (vault.writable && saver.current?.busy) saver.current.changed();
    if (vault.writable) void pull();
  }, [vault.writable, loaded, pull]);

  useEffect(() => editor.current?.refreshLinks(), [vault.files]);

  useEffect(
    () =>
      vault.onChange((head: Head) => {
        if (head.path !== path) return;
        vault.markRead(path);
        if (head.hash === null) return setNotice('This note was deleted on another device. If you keep typing, it is created again.');
        noteActivity(head.device, null);
        void pull(head.device);
      }),
    [vault, path, pull, noteActivity],
  );

  if (loaded === 'missing' || loaded === 'binary') {
    return (
      <Blank title={loaded === 'missing' ? 'This note is not in the vault' : 'This file is not text'}>
        {loaded === 'missing' ? 'It may have been renamed or deleted on another device. Choose another from the list.' : 'It cannot be shown or edited here.'}
      </Blank>
    );
  }

  const file = vault.files.find((f) => f.path === path);
  const words = wordCount(text);
  return (
    <DocFrame
      path={path}
      status={<Activity device={device} />}
      right={<ModeSwitch modes={MODES} mode={mode} onMode={setMode} />}
      notice={notice && <Notice onClose={() => setNotice(null)}>{notice}</Notice>}
    >
      <Box sx={{ flex: '1 1 0', minHeight: 0, overflowY: 'auto', display: 'flex', justifyContent: 'center', px: '28px', pt: '56px' }}>
        <Box sx={{ width: 680, maxWidth: '100%', flexShrink: 0, display: 'flex', flexDirection: 'column' }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '10px', pb: '28px' }}>
            <Box sx={{ color: color.muted, fontSize: 13, lineHeight: '16px', minHeight: 16 }}>
              {loaded === 'ready' && file && `Edited ${relativeTime(file.mtime)} · ${words.toLocaleString('en-US')} ${words === 1 ? 'word' : 'words'}`}
            </Box>
            <Box component="h1" sx={{ m: 0, color: color.ink, fontFamily: font.display, fontSize: 40, fontWeight: 600, letterSpacing: '-0.025em', lineHeight: '46px', overflowWrap: 'anywhere' }}>
              {displayName(path)}
            </Box>
          </Box>
          <Box ref={host} sx={{ display: mode === 'Write' ? 'block' : 'none', flex: '1 0 auto' }} />
          {mode === 'Read' && loaded === 'ready' && <Reader text={text} resolve={(target) => resolveLink(target, vault.files)} onLink={follow} />}
        </Box>
      </Box>
      {[...embeds].map(([element, target]) => createPortal(<Embed target={target} />, element))}
    </DocFrame>
  );
}
