// The left column of the design: wordmark and vault switcher, the search field,
// the file tree, and at the bottom the sync status and who is signed in.

import { useEffect, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { useRouter } from 'next/router';
import Box from '@mui/material/Box';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import type { VaultInfo } from '@vaultsync/core/api';
import { color, font } from '@vaultsync/ui/theme';
import { useActions } from '../lib/actions.tsx';
import { relativeTime } from '../lib/names.ts';
import { useNav } from '../lib/nav.tsx';
import { useSession } from '../lib/session.tsx';
import { useVault } from '../lib/vault.tsx';
import { FileTree } from './FileTree.tsx';
import { Chevron, SearchIcon, Wordmark, mod } from './Wordmark.tsx';

const monoSmall = { fontFamily: font.mono, fontSize: 12, lineHeight: '16px' } as const;
const plain = {
  border: 0,
  background: 'none',
  padding: 0,
  cursor: 'pointer',
  '&:focus-visible': { outline: `2px solid ${color.accent}`, outlineOffset: 2, borderRadius: '4px' },
} as const;

export const roleLabel = (role: string): string => (role === 'reader' ? 'read only' : role);

export function Frame({ top, children }: { top: ReactNode; children?: ReactNode }) {
  return (
    <Box
      component="aside"
      sx={{
        width: 272,
        flexShrink: 0,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
        borderRight: `1px solid ${color.line}`,
        p: '28px 16px 20px 20px',
      }}
    >
      {top}
      {children}
    </Box>
  );
}

export function VaultSwitcher({ vaults, current, onCreate }: { vaults: VaultInfo[]; current: string | null; onCreate: () => void }) {
  const nav = useNav();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: '8px', gap: 1 }}>
      <Wordmark />
      <Box
        component="button"
        type="button"
        aria-haspopup="menu"
        aria-label={current ? `Vault: ${current}. Switch vault` : 'Choose a vault'}
        onClick={(e: MouseEvent<HTMLElement>) => setAnchor(e.currentTarget)}
        sx={{ ...plain, ...monoSmall, display: 'flex', alignItems: 'center', gap: '6px', color: color.inkSoft, minWidth: 0 }}
      >
        <Box sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{current ?? 'vaults'}</Box>
        <Chevron />
      </Box>
      <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        {vaults.map((vault) => (
          <MenuItem
            key={vault.name}
            selected={vault.name === current}
            onClick={() => {
              setAnchor(null);
              if (vault.name !== current) void nav.openVault(vault.name);
            }}
            sx={{ display: 'flex', justifyContent: 'space-between', gap: 3, minWidth: 220 }}
          >
            <Box sx={{ fontFamily: font.mono, fontSize: 13 }}>{vault.name}</Box>
            <Box sx={{ color: vault.role === 'reader' ? color.warning : color.muted, fontSize: 12 }}>{roleLabel(vault.role)}</Box>
          </MenuItem>
        ))}
        {vaults.length === 0 && <MenuItem disabled>No vaults yet</MenuItem>}
        <MenuItem
          onClick={() => {
            setAnchor(null);
            onCreate();
          }}
          sx={{ color: color.accent, borderTop: `1px solid ${color.lineSoft}`, mt: 0.5 }}
        >
          New vault…
        </MenuItem>
      </Menu>
    </Box>
  );
}

export function Account() {
  const { session, signOut } = useSession();
  const nav = useNav();
  const router = useRouter();
  return (
    <Box sx={{ ...monoSmall, lineHeight: '18px', color: color.muted, display: 'flex', justifyContent: 'space-between', gap: 1 }}>
      <span>web · {session?.user.name}</span>
      <Box
        component="button"
        type="button"
        onClick={async () => {
          await nav.settle();
          await signOut();
          await router.replace('/login');
        }}
        sx={{ ...plain, ...monoSmall, color: color.inkSoft, '&:hover': { textDecoration: 'underline' } }}
      >
        Sign out
      </Box>
    </Box>
  );
}

/** "Synced just now", kept current, from the moment the last write was accepted. */
function SyncLine({ saved }: { saved: { state: string; at: number; detail?: string } }) {
  const vault = useVault();
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 20_000);
    return () => clearInterval(timer);
  }, []);

  let dot: string = color.accent;
  let text = `Synced ${relativeTime(saved.at)}`;
  if (vault.status === 'connecting') [dot, text] = [color.faint, 'Connecting…'];
  else if (vault.status === 'offline') [dot, text] = [color.warning, 'Offline: read only'];
  else if (vault.status === 'error' || vault.status === 'stopped') [dot, text] = [color.error, 'Not connected'];
  else if (saved.state === 'error') [dot, text] = [color.warning, 'Not saved yet'];
  else if (saved.state === 'saving' || saved.state === 'pending') [dot, text] = [color.accentLight, 'Saving…'];

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }} title={saved.detail}>
      <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: dot, flexShrink: 0 }} />
      <Box role="status" sx={{ color: color.ink, fontSize: 13, fontWeight: 500, lineHeight: '16px' }}>
        {text}
      </Box>
    </Box>
  );
}

export function Sidebar(props: { vaults: VaultInfo[]; saved: { state: string; at: number; detail?: string }; onSearch: () => void; onCreateVault: () => void }) {
  const vault = useVault();
  const actions = useActions();
  const count = vault.files.length;
  const live = vault.live;
  const small = { ...plain, fontFamily: font.body, fontSize: 13, lineHeight: '16px', color: color.accent, fontWeight: 500, '&:hover': { textDecoration: 'underline' } };

  return (
    <Frame top={<VaultSwitcher vaults={props.vaults} current={vault.name} onCreate={props.onCreateVault} />}>
      <Box
        component="button"
        type="button"
        onClick={props.onSearch}
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          height: 34,
          flexShrink: 0,
          px: '10px',
          bgcolor: color.surface,
          border: `1px solid ${color.line}`,
          borderRadius: '8px',
          cursor: 'text',
          '&:hover': { borderColor: color.muted },
          '&:focus-visible': { outline: `2px solid ${color.accent}`, outlineOffset: 1 },
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <SearchIcon />
          <Box sx={{ color: color.muted, fontFamily: font.body, fontSize: 13, lineHeight: '16px' }}>Search or jump to</Box>
        </Box>
        <Box sx={{ ...monoSmall, color: color.muted }}>{mod}K</Box>
      </Box>

      <FileTree />

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '10px', px: '8px' }}>
        {vault.writable && (
          <Box sx={{ display: 'flex', gap: '16px' }}>
            <Box component="button" type="button" onClick={() => actions.askNew('note')} sx={small}>
              New note
            </Box>
            <Box component="button" type="button" onClick={() => actions.askNew('drawing')} sx={small}>
              New drawing
            </Box>
          </Box>
        )}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <SyncLine saved={props.saved} />
          <Box sx={{ ...monoSmall, lineHeight: '18px', color: color.muted }}>
            {count} {count === 1 ? 'file' : 'files'}
            {live !== null && ` · ${live} ${live === 1 ? 'device' : 'devices'} live`}
            {vault.role === 'reader' && ' · read only'}
          </Box>
          <Account />
        </Box>
      </Box>
    </Frame>
  );
}
