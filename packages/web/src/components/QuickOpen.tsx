// Quick open, as in the design "Editor / 3 Quick open": names matched here as
// you type, contents matched by the server, then "New note" and "New drawing"
// for what was typed. The design's "open beside" hint is not built.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import Box from '@mui/material/Box';
import Dialog from '@mui/material/Dialog';
import { useQuery } from '@tanstack/react-query';
import { searchVault } from '@vaultsync/core/api';
import { color, font } from '@vaultsync/ui/theme';
import { useActions } from '../lib/actions.tsx';
import { displayName, folderOf, kindOf, relativeTime } from '../lib/names.ts';
import { useNav } from '../lib/nav.tsx';
import { SERVER, useSession } from '../lib/session.tsx';
import { useVault } from '../lib/vault.tsx';
import { SearchIcon } from './Wordmark.tsx';

const MAX_NAME_MATCHES = 8;
const mono = { fontFamily: font.mono, fontSize: 12, lineHeight: '16px' } as const;

interface Item {
  key: string;
  section: 'Notes' | 'Create';
  title: ReactNode;
  below?: ReactNode;
  right?: ReactNode;
  tall: boolean;
  run(): void | Promise<unknown>;
}

/** The text with every occurrence of the query in the accent colour. */
function Marked({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const parts: ReactNode[] = [];
  const lower = text.toLowerCase();
  const needle = query.toLowerCase();
  let at = 0;
  for (let hit = lower.indexOf(needle); hit >= 0; hit = lower.indexOf(needle, at)) {
    if (hit > at) parts.push(text.slice(at, hit));
    parts.push(
      <Box component="span" key={hit} sx={{ color: color.accent }}>
        {text.slice(hit, hit + needle.length)}
      </Box>,
    );
    at = hit + needle.length;
  }
  parts.push(text.slice(at));
  return <>{parts}</>;
}

function useDebounced<T>(value: T, ms: number): T {
  const [late, setLate] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setLate(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return late;
}

export function QuickOpen({ open, onClose }: { open: boolean; onClose: () => void }) {
  const vault = useVault();
  const nav = useNav();
  const actions = useActions();
  const { session } = useSession();
  const [typed, setTyped] = useState('');
  const [selected, setSelected] = useState(0);
  const [problem, setProblem] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const query = typed.trim();
  const searched = useDebounced(query, 200);

  useEffect(() => {
    if (open) {
      setTyped('');
      setSelected(0);
      setProblem('');
    }
  }, [open]);

  const contents = useQuery({
    queryKey: ['search', vault.name, searched],
    queryFn: () => searchVault(SERVER, session?.token as string, vault.name, searched),
    enabled: open && searched.length >= 2 && searched.length <= 100 && Boolean(session),
    staleTime: 10_000,
  });

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    const lower = query.toLowerCase();
    const openPath = (path: string) => () => {
      onClose();
      return nav.openFile(path);
    };
    const files = vault.files.filter((f) => kindOf(f.path) !== 'other' || lower);
    // A match in the name comes before a match only in the folder; recent files first within each.
    const named = files
      .map((file) => {
        const name = displayName(file.path).toLowerCase();
        const rank = !lower ? 0 : name.startsWith(lower) ? 0 : name.includes(lower) ? 1 : file.path.toLowerCase().includes(lower) ? 2 : -1;
        return { file, rank };
      })
      .filter((m) => m.rank >= 0)
      .sort((a, b) => a.rank - b.rank || b.file.mtime - a.file.mtime)
      .slice(0, MAX_NAME_MATCHES);
    const seen = new Set<string>();
    for (const { file } of named) {
      seen.add(file.path);
      const folder = folderOf(file.path);
      out.push({
        key: `n:${file.path}`,
        section: 'Notes',
        tall: true,
        title: (
          <>
            <Marked text={displayName(file.path)} query={query} />
            {kindOf(file.path) === 'drawing' && (
              <Box component="span" sx={{ ...mono, color: color.muted, ml: 1 }}>
                draw
              </Box>
            )}
          </>
        ),
        below: (
          <Box sx={{ ...mono, color: color.muted }}>
            <Marked text={folder ? `${folder}/` : '/'} query={query} />
          </Box>
        ),
        right: relativeTime(file.mtime),
        run: openPath(file.path),
      });
    }
    if (query === searched) {
      for (const hit of contents.data?.results ?? []) {
        if (seen.has(hit.path) || !vault.files.some((f) => f.path === hit.path)) continue;
        out.push({
          key: `c:${hit.path}`,
          section: 'Notes',
          tall: true,
          title: displayName(hit.path),
          below: (
            <Box sx={{ color: color.muted, fontSize: 13, lineHeight: '16px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              <Marked text={hit.snippet} query={query} />
            </Box>
          ),
          right: relativeTime(hit.mtime),
          run: openPath(hit.path),
        });
      }
    }
    if (query && vault.writable) {
      for (const kind of ['note', 'drawing'] as const) {
        out.push({
          key: `new:${kind}`,
          section: 'Create',
          tall: false,
          title: `New ${kind} “${query}”`,
          run: async () => {
            const failed = await actions.create(kind, query);
            if (failed) setProblem(failed);
            else onClose();
          },
        });
      }
    }
    return out;
  }, [query, searched, vault.files, vault.writable, contents.data, nav, actions, onClose]);

  useEffect(() => setSelected(0), [query]);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  function onKey(event: KeyboardEvent) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      if (items.length > 0) setSelected((at) => (at + step + items.length) % items.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      void items[Math.min(selected, items.length - 1)]?.run();
    }
  }

  const matches = items.filter((item) => item.section === 'Notes').length;
  let section = '';

  return (
    <Dialog
      open={open}
      onClose={onClose}
      aria-label="Search or jump to"
      slotProps={{
        paper: {
          sx: {
            position: 'fixed',
            top: 112,
            m: 0,
            width: 620,
            maxWidth: 'calc(100vw - 32px)',
            maxHeight: 'calc(100vh - 160px)',
            borderRadius: '14px',
            boxShadow: '0px 24px 60px rgba(35, 40, 43, 0.16), 0px 2px 6px rgba(35, 40, 43, 0.06)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          },
        },
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px', height: 60, flexShrink: 0, px: '20px', borderBottom: `1px solid ${color.selected}` }}>
        <SearchIcon size={16} />
        <Box
          component="input"
          autoFocus
          value={typed}
          onChange={(e: { target: { value: string } }) => setTyped(e.target.value)}
          onKeyDown={onKey}
          placeholder="Search or jump to"
          aria-label="Search or jump to"
          spellCheck={false}
          sx={{
            flex: '1 1 0',
            minWidth: 0,
            border: 0,
            outline: 0,
            background: 'none',
            color: color.ink,
            caretColor: color.accent,
            fontFamily: font.body,
            fontSize: 18,
            lineHeight: '24px',
            '&::placeholder': { color: color.muted },
          }}
        />
        <Box sx={{ ...mono, color: color.muted }}>esc</Box>
      </Box>

      <Box ref={list} role="listbox" sx={{ display: 'flex', flexDirection: 'column', p: '8px', overflowY: 'auto' }}>
        {items.map((item, index) => {
          const heading = item.section !== section ? item.section : null;
          section = item.section;
          const active = index === Math.min(selected, items.length - 1);
          return (
            <Box key={item.key} sx={{ display: 'contents' }}>
              {heading && (
                <Box sx={{ p: `${heading === 'Create' && index > 0 ? 14 : 8}px 12px 6px`, color: color.muted, fontSize: 12, fontWeight: 500, letterSpacing: '0.04em', lineHeight: '16px', textTransform: 'uppercase' }}>
                  {heading === 'Notes' && !query ? 'Recent' : heading}
                </Box>
              )}
              <Box
                role="option"
                aria-selected={active}
                onMouseMove={() => setSelected(index)}
                onClick={() => void item.run()}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '16px',
                  height: item.tall ? 52 : 40,
                  flexShrink: 0,
                  px: '12px',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  bgcolor: active ? color.selected : 'transparent',
                }}
              >
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
                  <Box sx={{ color: color.ink, fontSize: 15, fontWeight: active ? 500 : 400, lineHeight: '20px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.title}
                  </Box>
                  {item.below}
                </Box>
                <Box sx={active ? { ...mono, color: color.inkSoft, flexShrink: 0 } : { color: color.muted, fontSize: 13, lineHeight: '16px', flexShrink: 0 }}>
                  {active ? (item.section === 'Create' ? '↵ create' : '↵ open') : item.right}
                </Box>
              </Box>
            </Box>
          );
        })}
        {items.length === 0 && (
          <Box sx={{ color: color.muted, fontSize: 14, lineHeight: '20px', p: '16px 12px' }}>
            {vault.files.length === 0 ? 'This vault has no files yet.' : 'Nothing matches.'}
          </Box>
        )}
        {problem && (
          <Box role="alert" sx={{ color: color.warning, fontSize: 13, lineHeight: '18px', p: '8px 12px' }}>
            {problem}
          </Box>
        )}
      </Box>

      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0, p: '12px 20px', bgcolor: color.ground, borderTop: `1px solid ${color.selected}` }}>
        <Box sx={{ ...mono, color: color.inkSoft }}>↑↓ move ↵ open</Box>
        <Box sx={{ color: color.muted, fontSize: 13, lineHeight: '16px' }}>
          {contents.isFetching && query.length >= 2 ? 'Searching contents… ' : ''}
          {matches}
          {contents.data?.truncated && query === searched ? '+' : ''} of {vault.files.length} files
        </Box>
      </Box>
    </Dialog>
  );
}
