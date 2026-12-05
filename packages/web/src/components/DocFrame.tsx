// The right side of the design around a document: the 56 px top bar with the
// breadcrumb, what another device is doing, and the two-way switch.

import { useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import Box from '@mui/material/Box';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { color, font } from '@vaultsync/ui/theme';
import { useActions } from '../lib/actions.tsx';
import { displayName, folderOf } from '../lib/names.ts';
import { useVault } from '../lib/vault.tsx';

export function ModeSwitch<T extends string>({ modes, mode, onMode }: { modes: readonly [T, T]; mode: T; onMode: (mode: T) => void }) {
  return (
    <Box role="tablist" sx={{ display: 'flex', alignItems: 'center', gap: '2px', p: '3px', border: `1px solid ${color.line}`, borderRadius: '8px', flexShrink: 0 }}>
      {modes.map((each) => {
        const on = each === mode;
        return (
          <Box
            key={each}
            component="button"
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onMode(each)}
            sx={{
              border: 0,
              cursor: 'pointer',
              p: '5px 12px',
              borderRadius: '5px',
              bgcolor: on ? color.ink : 'transparent',
              color: on ? color.surface : color.inkSoft,
              fontFamily: font.body,
              fontSize: 13,
              fontWeight: on ? 500 : 400,
              lineHeight: '16px',
              '&:focus-visible': { outline: `2px solid ${color.accent}`, outlineOffset: 2 },
            }}
          >
            {each}
          </Box>
        );
      })}
    </Box>
  );
}

/** "mira-iphone is editing", with the device in the design's mono type. */
export function Activity({ device }: { device: string | null }) {
  if (!device) return null;
  return (
    <Box role="status" sx={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
      <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: color.warning, flexShrink: 0 }} />
      <Box sx={{ color: color.inkSoft, fontSize: 13, lineHeight: '16px', whiteSpace: 'nowrap' }}>
        <Box component="span" sx={{ color: color.ink, fontFamily: font.mono, fontSize: 12 }}>
          {device}
        </Box>{' '}
        is editing
      </Box>
    </Box>
  );
}

export function DocFrame(props: { path: string; status?: ReactNode; right?: ReactNode; notice?: ReactNode; children: ReactNode }) {
  const vault = useVault();
  const actions = useActions();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const folders = folderOf(props.path).split('/').filter(Boolean);
  const readOnly = vault.role === 'reader' ? 'Read only' : vault.status !== 'online' ? 'Offline: read only' : null;

  return (
    <Box component="main" sx={{ flex: '1 1 0', minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column', bgcolor: color.surface }}>
      <Box sx={{ height: 56, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 3, px: '28px', borderBottom: `1px solid ${color.selected}` }}>
        <Box aria-label="Location" sx={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, fontSize: 13, lineHeight: '16px', whiteSpace: 'nowrap' }}>
          {folders.map((folder, index) => (
            <Box key={index} sx={{ display: 'contents' }}>
              <Box sx={{ color: color.muted }}>{folder}</Box>
              <Box sx={{ color: '#A9A596' }}>/</Box>
            </Box>
          ))}
          <Box sx={{ color: color.ink, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis' }}>{displayName(props.path)}</Box>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '20px', minWidth: 0 }}>
          {props.status}
          {readOnly && (
            <Box sx={{ color: color.warning, fontSize: 13, fontWeight: 500, lineHeight: '16px', whiteSpace: 'nowrap' }}>{readOnly}</Box>
          )}
          {props.right}
          {vault.writable && (
            <>
              <Box
                component="button"
                type="button"
                aria-label="More actions for this document"
                aria-haspopup="menu"
                onClick={(e: MouseEvent<HTMLElement>) => setAnchor(e.currentTarget)}
                sx={{ border: 0, background: 'none', cursor: 'pointer', p: '6px 4px', mx: '-4px', color: color.muted, fontSize: 18, lineHeight: '16px', borderRadius: '6px', '&:hover': { color: color.ink }, '&:focus-visible': { outline: `2px solid ${color.accent}` } }}
              >
                ⋯
              </Box>
              <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
                <MenuItem
                  onClick={() => {
                    setAnchor(null);
                    actions.askRename(props.path);
                  }}
                >
                  Rename or move
                </MenuItem>
                <MenuItem
                  sx={{ color: color.error }}
                  onClick={() => {
                    setAnchor(null);
                    actions.askDelete(props.path);
                  }}
                >
                  Delete
                </MenuItem>
              </Menu>
            </>
          )}
        </Box>
      </Box>
      {props.notice}
      {props.children}
    </Box>
  );
}

/** A line under the top bar for something the user should know about this document. */
export function Notice({ children, onClose }: { children: ReactNode; onClose?: () => void }) {
  return (
    <Box role="alert" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, px: '28px', py: '10px', bgcolor: '#F6EBDF', borderBottom: `1px solid ${color.line}`, color: color.ink, fontSize: 13, lineHeight: '18px' }}>
      <Box>{children}</Box>
      {onClose && (
        <Box component="button" type="button" onClick={onClose} sx={{ border: 0, background: 'none', cursor: 'pointer', color: color.inkSoft, fontFamily: font.body, fontSize: 13, fontWeight: 500, p: 0, flexShrink: 0 }}>
          Dismiss
        </Box>
      )}
    </Box>
  );
}

/** The middle of the page when there is no document to show. */
export function Blank({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Box component="main" sx={{ flex: '1 1 0', minWidth: 0, height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: color.surface, p: 4 }}>
      <Box sx={{ maxWidth: 420 }}>
        <Box sx={{ fontFamily: font.display, fontSize: 26, fontWeight: 600, letterSpacing: '-0.015em', lineHeight: '32px', color: color.ink }}>{title}</Box>
        <Box sx={{ color: color.inkSoft, fontSize: 14, lineHeight: '22px', mt: 1 }}>{children}</Box>
      </Box>
    </Box>
  );
}
