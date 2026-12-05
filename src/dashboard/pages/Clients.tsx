// Every known device: the connected clients as on Overview, then the devices that are offline.

import Box from '@mui/material/Box';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import type { OfflineDevice } from '../api.ts';
import { Aside, Dot, EmptyLine, Machine, NameLink, PageHeader, Pending, SectionHead } from '../components/bits.tsx';
import { ClientsTable, DOT_COLUMN } from '../components/ClientsTable.tsx';
import { ago, exactTime, platformName, plural } from '../format.ts';
import { useClients } from '../queries.ts';
import { color } from '../theme.ts';

function OfflineTable({ devices, now }: { devices: OfflineDevice[]; now: number }) {
  // Most recently seen first; devices that never connected last.
  const sorted = [...devices].sort((a, b) => (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0) || a.device.localeCompare(b.device));
  return (
    <Table aria-label="Offline devices">
      <TableHead>
        <TableRow>
          <TableCell sx={{ width: DOT_COLUMN }} />
          <TableCell>Machine</TableCell>
          <TableCell sx={{ width: 120 }}>User</TableCell>
          <TableCell align="right" sx={{ width: 300 }}>
            Last seen
          </TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {sorted.map((device) => (
          <TableRow key={device.deviceId}>
            <TableCell>
              <Dot state="offline" />
            </TableCell>
            <TableCell>
              <Machine name={device.device} note={platformName(device.platform)} />
            </TableCell>
            <TableCell>
              <NameLink to={`/users/${encodeURIComponent(device.user)}`}>
                <Box component="span" sx={{ fontWeight: 400 }}>
                  {device.user}
                </Box>
              </NameLink>
            </TableCell>
            <TableCell align="right" sx={{ color: color.muted, fontSize: 13 }} title={exactTime(device.lastSeenAt)}>
              {ago(device.lastSeenAt, now)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function ClientsPage() {
  const clients = useClients();
  const now = Date.now();
  const data = clients.data;
  return (
    <>
      <PageHeader
        eyebrow={data ? `${plural(data.connected.length + data.offline.length, 'known device')}` : 'Devices'}
        title="Clients"
      />
      {!data ? (
        <Box sx={{ borderTop: `1px solid ${color.ink}` }}>
          <Pending error={clients.error} />
        </Box>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '40px', borderTop: `1px solid ${color.ink}`, pt: '28px', maxWidth: 880 }}>
          <Box>
            <SectionHead title="Connected" aside={<Aside>{plural(data.connected.length, 'client')} · changes in the last 24 hours</Aside>} />
            {data.connected.length > 0 ? (
              <ClientsTable clients={data.connected} now={now} />
            ) : (
              <Box sx={{ borderTop: `1px solid ${color.line}` }}>
                <EmptyLine dot>No client is connected.</EmptyLine>
              </Box>
            )}
          </Box>
          <Box>
            <SectionHead title="Offline" aside={<Aside>{plural(data.offline.length, 'device')}</Aside>} />
            {data.offline.length > 0 ? (
              <OfflineTable devices={data.offline} now={now} />
            ) : (
              <Box sx={{ borderTop: `1px solid ${color.line}` }}>
                <EmptyLine>
                  {data.connected.length > 0 ? 'Every known device is connected.' : 'No device has signed in yet.'}
                </EmptyLine>
              </Box>
            )}
          </Box>
        </Box>
      )}
    </>
  );
}
