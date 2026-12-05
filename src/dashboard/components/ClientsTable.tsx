// The table of connected clients, as on Overview and on the Clients page.

import Box from '@mui/material/Box';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import type { ConnectedClient } from '../api.ts';
import { count, duration, exactTime, platformName, plural } from '../format.ts';
import { color } from '../theme.ts';
import { Dot, Machine, Mono, NameLink } from './bits.tsx';

export const DOT_COLUMN = 22;

export function ClientsTable({ clients, now }: { clients: ConnectedClient[]; now: number }) {
  return (
    <Table aria-label="Connected clients">
      <TableHead>
        <TableRow>
          <TableCell sx={{ width: DOT_COLUMN }} />
          <TableCell>Machine</TableCell>
          <TableCell sx={{ width: 120 }}>User</TableCell>
          <TableCell sx={{ width: 120 }}>Vault</TableCell>
          <TableCell align="right" sx={{ width: 84 }} title="Changes in the last 24 hours">
            Changes
          </TableCell>
          <TableCell align="right" sx={{ width: 96 }}>
            Connected
          </TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {clients.map((client) => (
          // A device may be joined to more than one vault.
          <TableRow key={`${client.deviceId}/${client.vault}`}>
            <TableCell>
              <Dot state={client.conflicts > 0 ? 'conflict' : 'live'} />
            </TableCell>
            <TableCell>
              {client.conflicts > 0 ? (
                <Machine name={client.device} note={plural(client.conflicts, 'conflict')} noteColor={color.warning} />
              ) : (
                <Machine name={client.device} note={platformName(client.platform)} />
              )}
            </TableCell>
            <TableCell>
              <NameLink to={`/users/${encodeURIComponent(client.user)}`}>
                <Box component="span" sx={{ fontWeight: 400 }}>
                  {client.user}
                </Box>
              </NameLink>
            </TableCell>
            <TableCell sx={{ color: color.inkSoft }}>{client.vault}</TableCell>
            <TableCell align="right">
              <Mono>{count(client.changes)}</Mono>
            </TableCell>
            <TableCell align="right" sx={{ color: color.muted, fontSize: 13 }} title={exactTime(client.joinedAt)}>
              {duration(Math.max(0, now - client.joinedAt))}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
