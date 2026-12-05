// Overview, as in the Paper design: four figures, the connected clients, changes by user and the vaults.

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { Clients, Overview, VaultRow } from '../api.ts';
import {
  Aside,
  Dot,
  EmptyLine,
  Mono,
  NameLink,
  PageHeader,
  PageLink,
  Pending,
  Problem,
  RangeSelector,
  SectionHead,
} from '../components/bits.tsx';
import { ClientsTable, DOT_COLUMN } from '../components/ClientsTable.tsx';
import { NewVaultDialog } from '../components/dialogs.tsx';
import { ago, bytes, count, longDate, plural, rangeTitle, rangeWords, span } from '../format.ts';
import { useClients, useOverview, useVaults } from '../queries.ts';
import { useRange } from '../session.tsx';
import { color, font } from '../theme.ts';

function Figure({
  label,
  value,
  note,
  accent,
  first,
  last,
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  accent?: boolean;
  first?: boolean;
  last?: boolean;
}) {
  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        flex: `${first ? 1.3 : 1} 1 0`,
        minWidth: 0,
        pt: '20px',
        pb: '22px',
        pl: first ? 0 : '24px',
        pr: last ? 0 : '24px',
        borderLeft: first ? 0 : `1px solid ${color.line}`,
      }}
    >
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {label}
      </Typography>
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: '10px' }}>
        <Box
          sx={{
            flexShrink: 0,
            fontFamily: font.display,
            fontSize: 56,
            fontWeight: 600,
            letterSpacing: '-0.03em',
            lineHeight: '56px',
            whiteSpace: 'pre',
            color: accent ? color.accent : color.ink,
          }}
        >
          {value}
        </Box>
        {note && (
          <Typography variant="body1" noWrap sx={{ color: color.inkSoft }}>
            {note}
          </Typography>
        )}
      </Box>
    </Box>
  );
}

function Figures({ overview }: { overview: Overview | undefined }) {
  const { range } = useRange();
  const dash = '–';
  const users = overview?.byUser.filter((u) => u.changes > 0).length ?? 0;
  return (
    <Box sx={{ display: 'flex', borderTop: `1px solid ${color.ink}`, borderBottom: `1px solid ${color.line}` }}>
      <Figure
        first
        accent
        label="Clients connected"
        value={overview ? count(overview.clients.connected) : dash}
        note={overview && `of ${plural(overview.clients.known, 'known device')}`}
      />
      <Figure
        label={rangeTitle('Changes', range)}
        value={overview ? count(overview.changes) : dash}
        note={overview && users > 0 && `by ${plural(users, 'user')}`}
      />
      <Figure
        label="Vaults syncing"
        value={overview ? count(overview.vaults.active) : dash}
        note={overview && `of ${count(overview.vaults.total)} · ${bytes(overview.vaults.bytes)} stored`}
      />
      <Figure last label={rangeTitle('Conflicts', range)} value={overview ? count(overview.conflicts) : dash} />
    </Box>
  );
}

function ConnectedClients({ clients, known, now }: { clients: Clients; known: number; now: number }) {
  const lastSeen = clients.offline
    .filter((d) => d.lastSeenAt !== null)
    .sort((a, b) => (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0))[0];
  const offline = clients.offline.length;
  return (
    <Box>
      <SectionHead title="Connected clients" aside={<PageLink to="/clients">All {plural(known, 'device')}</PageLink>} />
      {clients.connected.length > 0 ? (
        <>
          <ClientsTable clients={clients.connected} now={now} />
          {offline > 0 && (
            <Box sx={{ display: 'flex', alignItems: 'center', height: 46, borderTop: `1px solid ${color.lineSoft}` }}>
              <Box sx={{ width: DOT_COLUMN, flexShrink: 0 }}>
                <Dot state="offline" />
              </Box>
              <Typography variant="body2" sx={{ color: 'text.secondary' }} noWrap>
                {plural(offline, 'device')} offline
                {lastSeen && (
                  <>
                    {' · last seen '}
                    <Box component="span" sx={{ color: color.ink }}>
                      {lastSeen.device}
                    </Box>
                    , {ago(lastSeen.lastSeenAt, now)}
                  </>
                )}
              </Typography>
            </Box>
          )}
        </>
      ) : (
        <Box sx={{ borderTop: `1px solid ${color.line}` }}>
          <EmptyLine dot>
            {known === 0
              ? 'No client is connected, and no device has signed in yet.'
              : `No client is connected. ${plural(offline, 'known device')} ${offline === 1 ? 'is' : 'are'} offline.`}
          </EmptyLine>
        </Box>
      )}
    </Box>
  );
}

function ChangesByUser({ overview }: { overview: Overview }) {
  const { range } = useRange();
  const users = overview.byUser.filter((u) => u.changes > 0);
  const most = Math.max(1, ...users.map((u) => u.changes));
  return (
    <Box>
      <SectionHead title="Changes by user" aside={<Aside>{rangeWords(range)}, split by machine</Aside>} />
      {users.length === 0 ? (
        <Box sx={{ borderTop: `1px solid ${color.line}` }}>
          <EmptyLine>No changes {range === 'today' ? 'yet today' : `in the last ${rangeWords(range)}`}.</EmptyLine>
        </Box>
      ) : (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: 'minmax(56px, max-content) 1fr minmax(44px, max-content)',
            gridAutoRows: '40px',
            columnGap: '14px',
            alignItems: 'center',
          }}
        >
          {users.map((user) => {
            const devices = user.devices.filter((d) => d.changes > 0);
            return (
              <Box key={user.user} sx={{ display: 'contents' }}>
                <Box sx={{ maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  <NameLink to={`/users/${encodeURIComponent(user.user)}`}>{user.user}</NameLink>
                </Box>
                <Box
                  role="img"
                  aria-label={devices.map((d) => `${d.device}: ${count(d.changes)}`).join(', ')}
                  sx={{ display: 'flex', gap: '2px', height: 10, width: `${(user.changes / most) * 100}%` }}
                >
                  {devices.map((d, i) => (
                    <Box
                      key={d.device}
                      title={`${d.device}: ${count(d.changes)}`}
                      sx={{
                        flex: `${d.changes} 0 0`,
                        minWidth: 3,
                        borderRadius: '2px',
                        backgroundColor: i % 2 === 0 ? color.accent : color.accentLight,
                      }}
                    />
                  ))}
                </Box>
                <Mono sx={{ textAlign: 'right' }}>{count(user.changes)}</Mono>
              </Box>
            );
          })}
        </Box>
      )}
    </Box>
  );
}

function Vaults({ vaults, now }: { vaults: VaultRow[]; now: number }) {
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  // Busiest first, as in the design; idle vaults close the list.
  const sorted = [...vaults].sort((a, b) => b.clients - a.clients || a.name.localeCompare(b.name));
  return (
    <Box>
      <SectionHead
        ruled
        title="Vaults"
        aside={
          <Box
            component="button"
            type="button"
            onClick={() => setCreating(true)}
            sx={{
              p: 0,
              border: 0,
              background: 'none',
              cursor: 'pointer',
              fontFamily: font.body,
              fontSize: 13,
              fontWeight: 500,
              lineHeight: '16px',
              color: color.accent,
              '&:hover': { textDecoration: 'underline' },
            }}
          >
            New vault
          </Box>
        }
      />
      {sorted.length === 0 && <EmptyLine>No vaults yet. Create one here, or from a device when it first signs in.</EmptyLine>}
      {sorted.map((vault, i) => (
        <Box
          key={vault.name}
          sx={{
            display: 'flex',
            alignItems: 'center',
            height: 46,
            borderBottom: i === sorted.length - 1 ? 0 : `1px solid ${color.lineSoft}`,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'baseline', gap: '8px', flex: '1 1 0', minWidth: 0 }}>
            <Box sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              <NameLink to={`/vaults/${encodeURIComponent(vault.name)}`}>{vault.name}</NameLink>
            </Box>
            <Typography variant="caption" noWrap sx={{ color: 'text.secondary', flexShrink: 0 }}>
              {plural(vault.files, 'file')} · {bytes(vault.bytes)}
            </Typography>
          </Box>
          <Typography
            variant="body2"
            noWrap
            sx={{ flexShrink: 0, width: 110, textAlign: 'right', color: vault.clients > 0 ? color.accent : color.muted }}
          >
            {vault.clients > 0
              ? `${plural(vault.clients, 'client')} live`
              : vault.lastChangeAt === null || now - vault.lastChangeAt < 60_000
                ? 'idle'
                : `idle ${span(now - vault.lastChangeAt)}`}
          </Typography>
        </Box>
      ))}
      {creating && (
        <NewVaultDialog onClose={() => setCreating(false)} onCreated={(name) => navigate(`/vaults/${encodeURIComponent(name)}`)} />
      )}
    </Box>
  );
}

export function OverviewPage() {
  const { range } = useRange();
  const overview = useOverview(range);
  const clients = useClients();
  const vaults = useVaults();
  const now = Date.now();
  return (
    <>
      <PageHeader eyebrow={longDate(now)} title="Overview" action={<RangeSelector />} />
      <Box>
        <Figures overview={overview.data} />
        {!overview.data && <Problem error={overview.error} sx={{ pt: '14px' }} />}
      </Box>
      <Box sx={{ display: 'flex', gap: '48px', alignItems: 'flex-start' }}>
        <Box sx={{ flex: '1.45 1 0', minWidth: 0 }}>
          {clients.data ? (
            <ConnectedClients
              clients={clients.data}
              known={overview.data?.clients.known ?? clients.data.connected.length + clients.data.offline.length}
              now={now}
            />
          ) : (
            <>
              <SectionHead title="Connected clients" />
              <Pending error={clients.error} />
            </>
          )}
        </Box>
        <Box sx={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '32px' }}>
          {overview.data ? (
            <ChangesByUser overview={overview.data} />
          ) : (
            <Box>
              <SectionHead title="Changes by user" />
              <Pending error={overview.error} />
            </Box>
          )}
          {vaults.data ? (
            <Vaults vaults={vaults.data} now={now} />
          ) : (
            <Box>
              <SectionHead ruled title="Vaults" />
              <Pending error={vaults.error} />
            </Box>
          )}
        </Box>
      </Box>
    </>
  );
}
