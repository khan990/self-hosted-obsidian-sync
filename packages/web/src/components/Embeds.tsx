// What `![[name]]` shows in a note: an image from the vault, a preview of a
// drawing as in the design (the picture, its file name, "Open drawing"), or a
// named link for anything else.

import { useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import { decodeText } from '@vaultsync/core/merge';
import { color, font } from '@vaultsync/ui/theme';
import { parseDrawing } from '../lib/excalidraw-file.ts';
import { baseName, kindOf, resolveLink } from '../lib/names.ts';
import { useNav } from '../lib/nav.tsx';
import { useVault } from '../lib/vault.tsx';

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  bmp: 'image/bmp',
};

/** Where Excalidraw finds its fonts: copied into the build, so nothing is fetched from another origin. */
export function useExcalidrawAssets(): void {
  if (typeof window !== 'undefined') {
    (window as unknown as { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH ??= `${process.env.__NEXT_ROUTER_BASEPATH ?? '/app'}/excalidraw/`;
  }
}

/** The content of a vault file, read again whenever the file changes. */
function useFileBytes(path: string | null): { data: Uint8Array | null; failed: boolean } {
  const vault = useVault();
  const hash = path ? vault.files.find((f) => f.path === path)?.hash : undefined;
  const [state, setState] = useState<{ data: Uint8Array | null; failed: boolean }>({ data: null, failed: false });
  useEffect(() => {
    if (!path || !hash || !vault.remote) return;
    let current = true;
    vault.remote.read(path).then(
      (read) => current && setState({ data: read.data, failed: false }),
      () => current && setState({ data: null, failed: true }),
    );
    return () => {
      current = false;
    };
  }, [path, hash, vault.remote]);
  return state;
}

function VaultImage({ path, alt }: { path: string; alt: string }) {
  const { data } = useFileBytes(path);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!data) return;
    const type = MIME[path.slice(path.lastIndexOf('.') + 1).toLowerCase()] ?? 'application/octet-stream';
    const made = URL.createObjectURL(new Blob([data as BlobPart], { type }));
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [data, path]);
  if (!url) return <Box sx={{ height: 120, borderRadius: '10px', bgcolor: color.ground }} aria-label={`Loading ${alt}`} />;
  // An SVG shown through <img> cannot run scripts.
  return <Box component="img" src={url} alt={alt} sx={{ display: 'block', maxWidth: '100%', borderRadius: '6px' }} />;
}

function DrawingPreview({ path }: { path: string }) {
  useExcalidrawAssets();
  const nav = useNav();
  const { data, failed } = useFileBytes(path);
  const frame = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'shown' | 'empty' | 'unreadable'>('loading');

  useEffect(() => {
    if (failed) setState('unreadable');
    if (!data) return;
    const drawing = parseDrawing(decodeText(data) ?? '');
    if (!drawing) return setState('unreadable');
    const elements = drawing.scene.elements.filter((el) => !el.isDeleted);
    if (elements.length === 0) return setState('empty');
    let current = true;
    void import('@excalidraw/excalidraw').then(async ({ exportToSvg }) => {
      const svg = await exportToSvg({
        elements: elements as never,
        appState: { ...drawing.scene.appState, exportBackground: false, exportEmbedScene: false } as never,
        files: drawing.scene.files as never,
        exportPadding: 16,
        // Putting the fonts inside the picture needs a worker and code evaluation that the page's
        // Content-Security-Policy does not allow. The text uses the drawing fonts the page has loaded.
        skipInliningFonts: true,
      });
      if (!current || !frame.current) return;
      // Its natural size, shrunk to fit the note's column and a sensible height.
      const width = Number.parseFloat(svg.getAttribute('width') ?? '') || 520;
      const height = Number.parseFloat(svg.getAttribute('height') ?? '') || 130;
      const scale = Math.min(1, 640 / width, 360 / height);
      svg.setAttribute('width', String(Math.round(width * scale)));
      svg.setAttribute('height', String(Math.round(height * scale)));
      svg.style.display = 'block';
      svg.style.maxWidth = '100%';
      svg.style.height = 'auto';
      frame.current.replaceChildren(svg);
      setState('shown');
    }).catch(() => current && setState('unreadable'));
    return () => {
      current = false;
    };
  }, [data, failed]);

  const note = state === 'loading' ? 'Loading drawing…' : state === 'empty' ? 'Empty drawing' : state === 'unreadable' ? 'This drawing could not be shown' : null;
  return (
    <Box sx={{ bgcolor: '#FFFFFF', border: `1px solid ${color.line}`, borderRadius: '10px', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ minHeight: 176, display: 'flex', alignItems: 'center', justifyContent: 'center', p: state === 'shown' ? '8px' : 0 }}>
        <Box ref={frame} sx={{ display: state === 'shown' ? 'block' : 'none', maxWidth: '100%' }} />
        {note && <Box sx={{ color: color.muted, fontFamily: font.body, fontSize: 13 }}>{note}</Box>}
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, bgcolor: color.surface, borderTop: `1px solid ${color.selected}`, p: '10px 14px' }}>
        <Box sx={{ color: color.inkSoft, fontFamily: font.mono, fontSize: 12, lineHeight: '16px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {baseName(path).replace(/\.md$/i, '')}
        </Box>
        <Box
          component="button"
          type="button"
          onClick={() => void nav.openFile(path)}
          sx={{ border: 0, background: 'none', p: 0, cursor: 'pointer', color: color.accent, fontFamily: font.body, fontSize: 13, fontWeight: 500, lineHeight: '16px', flexShrink: 0, '&:hover': { textDecoration: 'underline' } }}
        >
          Open drawing
        </Box>
      </Box>
    </Box>
  );
}

/** `![[target]]`, by what the target turns out to be. */
export function Embed({ target }: { target: string }) {
  const vault = useVault();
  const nav = useNav();
  const path = resolveLink(target, vault.files) ?? vault.files.find((f) => f.path === target)?.path ?? null;
  if (!path) {
    return <Box sx={{ color: color.muted, fontFamily: font.mono, fontSize: 14 }}>![[{target}]] (not in this vault)</Box>;
  }
  const kind = kindOf(path);
  if (kind === 'drawing') return <DrawingPreview path={path} />;
  if (kind === 'image') return <VaultImage path={path} alt={baseName(path)} />;
  return (
    <Box
      component="button"
      type="button"
      onClick={() => void nav.openFile(path)}
      sx={{ border: `1px solid ${color.line}`, borderRadius: '6px', background: color.surface, p: '6px 10px', cursor: 'pointer', color: color.accent, fontFamily: font.mono, fontSize: 13 }}
    >
      {baseName(path)}
    </Box>
  );
}
