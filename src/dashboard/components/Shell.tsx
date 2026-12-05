// The frame around every page: the sidebar with navigation and server status, and the page beside it.

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { count } from '../format.ts';
import { useClients, useServerHealth, useUsers, useVaults } from '../queries.ts';
import { useSession } from '../session.tsx';
import { color, font } from '../theme.ts';

export function Wordmark() {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden style={{ flexShrink: 0 }}>
        <path d="M10 1.5 17.5 6v8L10 18.5 2.5 14V6L10 1.5Z" fill={color.ink} />
        <path d="M10 6.2 13.6 8.3v4.1L10 14.5l-3.6-2.1V8.3L10 6.2Z" fill={color.accent} />
      </svg>
      <Box sx={{ fontFamily: font.display, fontSize: 17, fontWeight: 600, letterSpacing: '-0.01em', lineHeight: '22px' }}>
        VaultSync
      </Box>
    </Box>
  );
}

function NavItem({ to, label, n, end }: { to: string; label: string; n?: number; end?: boolean }) {
  return (
    <Box
      component={NavLink}
      to={to}
      end={end}
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexShrink: 0,
        height: 34,
        px: '10px',
        borderRadius: '6px',
        color: color.inkSoft,
        fontSize: 14,
        lineHeight: '18px',
        textDecoration: 'none',
        '&:hover': { color: color.ink },
        '&.active': { backgroundColor: color.selected, color: color.ink, fontWeight: 500 },
        '&:focus-visible': { outline: `2px solid ${color.accent}`, outlineOffset: -2 },
      }}
    >
      <span>{label}</span>
      {n !== undefined && (
        <Box component="span" sx={{ fontFamily: font.mono, fontSize: 12, lineHeight: '16px', fontWeight: 400, color: color.muted }}>
          {count(n)}
        </Box>
      )}
    </Box>
  );
}

function ServerStatus() {
  const health = useServerHealth();
  const { state, signOut } = useSession();
  const down = health.isError || health.data === false;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: '6px', px: '10px' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Box
          sx={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            flexShrink: 0,
            backgroundColor: down ? color.error : health.data ? color.accent : color.faint,
          }}
        />
        <Typography variant="body2" sx={{ fontWeight: 500 }}>
          {down ? 'Server unreachable' : health.data ? 'Server healthy' : 'Checking server'}
        </Typography>
      </Box>
      <Box sx={{ fontFamily: font.mono, fontSize: 12, lineHeight: '18px', color: color.muted, overflowWrap: 'anywhere' }}>
        {window.location.host}
        <br />
        {state.status === 'in' ? state.user.name : ''}
        {' · '}
        <Box
          component="button"
          type="button"
          onClick={signOut}
          sx={{
            p: 0,
            border: 0,
            background: 'none',
            font: 'inherit',
            color: color.accent,
            cursor: 'pointer',
            '&:hover': { textDecoration: 'underline' },
          }}
        >
          sign out
        </Box>
      </Box>
    </Box>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  // The same queries the pages use, so the counts cost no extra requests while a page is polling.
  const clients = useClients();
  const users = useUsers();
  const vaults = useVaults();
  return (
    <Box sx={{ display: 'flex', height: '100vh', minWidth: 1024 }}>
      <Box
        component="nav"
        sx={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          flexShrink: 0,
          width: 232,
          height: '100%',
          pt: '28px',
          pr: '20px',
          pb: '24px',
          pl: '28px',
          borderRight: `1px solid ${color.line}`,
        }}
      >
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '36px' }}>
          <Wordmark />
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <NavItem to="/" end label="Overview" />
            <NavItem to="/clients" label="Clients" n={clients.data?.connected.length} />
            <NavItem to="/users" label="Users" n={users.data?.length} />
            <NavItem to="/vaults" label="Vaults" n={vaults.data?.length} />
          </Box>
        </Box>
        <ServerStatus />
      </Box>
      <Box component="main" sx={{ flex: '1 1 0', minWidth: 0, height: '100%', overflowY: 'auto' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '36px', px: '48px', pt: '40px', pb: '48px' }}>{children}</Box>
      </Box>
    </Box>
  );
}
