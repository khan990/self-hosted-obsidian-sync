// All vaults. A vault's name leads to its members.

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { EmptyLine, Mono, NameLink, PageHeader, Pending } from '../components/bits.tsx';
import { NewVaultDialog } from '../components/dialogs.tsx';
import { ago, bytes, count, exactTime, plural } from '../format.ts';
import { useVaults } from '../queries.ts';
import { color } from '../theme.ts';

export function VaultsPage() {
  const vaults = useVaults();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const data = vaults.data;
  const now = Date.now();
  return (
    <>
      <PageHeader
        eyebrow={
          data ? `${plural(data.length, 'vault')} · ${bytes(data.reduce((sum, v) => sum + v.bytes, 0))} stored` : 'Storage'
        }
        title="Vaults"
        action={
          <Button variant="contained" onClick={() => setCreating(true)}>
            New vault
          </Button>
        }
      />
      <Box sx={{ borderTop: `1px solid ${color.ink}`, pt: '12px', maxWidth: 880 }}>
        {!data ? (
          <Pending error={vaults.error} />
        ) : data.length === 0 ? (
          <EmptyLine>No vaults yet. Create one here, or from a device when it first signs in.</EmptyLine>
        ) : (
          <Table aria-label="Vaults">
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell align="right" sx={{ width: 90 }}>
                  Files
                </TableCell>
                <TableCell align="right" sx={{ width: 100 }}>
                  Size
                </TableCell>
                <TableCell align="right" sx={{ width: 100 }}>
                  Members
                </TableCell>
                <TableCell align="right" sx={{ width: 150 }}>
                  Last change
                </TableCell>
                <TableCell align="right" sx={{ width: 130 }}>
                  Clients
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.map((vault) => (
                <TableRow key={vault.name}>
                  <TableCell>
                    <NameLink to={`/vaults/${encodeURIComponent(vault.name)}`}>{vault.name}</NameLink>
                  </TableCell>
                  <TableCell align="right">
                    <Mono>{count(vault.files)}</Mono>
                  </TableCell>
                  <TableCell align="right">
                    <Mono>{bytes(vault.bytes)}</Mono>
                  </TableCell>
                  <TableCell align="right">
                    <Mono>{count(vault.members.length)}</Mono>
                  </TableCell>
                  <TableCell align="right" sx={{ color: color.muted, fontSize: 13 }} title={exactTime(vault.lastChangeAt)}>
                    {ago(vault.lastChangeAt, now)}
                  </TableCell>
                  <TableCell align="right" sx={{ fontSize: 13, color: vault.clients > 0 ? color.accent : color.muted }}>
                    {vault.clients > 0 ? `${plural(vault.clients, 'client')} live` : 'idle'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Box>
      {creating && (
        <NewVaultDialog onClose={() => setCreating(false)} onCreated={(name) => navigate(`/vaults/${encodeURIComponent(name)}`)} />
      )}
    </>
  );
}
