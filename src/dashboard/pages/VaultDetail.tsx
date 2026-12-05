// One vault: its figures and its members, with the controls to add a member, change a role and remove a member.

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Select from '@mui/material/Select';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { useState } from 'react';
import { useParams } from 'react-router';
import { ROLES, api } from '../api.ts';
import type { Role, VaultRow } from '../api.ts';
import { EmptyLine, Fact, Mono, NameLink, PageHeader, PageLink, Pending, Problem, RowAction, SectionHead } from '../components/bits.tsx';
import { AddMemberDialog, ConfirmDialog } from '../components/dialogs.tsx';
import { ago, bytes, count, exactTime, plural } from '../format.ts';
import { useChange, useUsers, useVaults } from '../queries.ts';
import { color } from '../theme.ts';

function Members({ vault }: { vault: VaultRow }) {
  const users = useUsers();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const setRole = useChange(({ user, role }: { user: string; role: Role }) => api.setMember(vault.name, user, role));
  const members = new Set(vault.members.map((m) => m.user));
  // A disabled user cannot sign in, so adding one would do nothing.
  const candidates = (users.data ?? []).filter((u) => !u.disabled && !members.has(u.name)).map((u) => u.name);
  return (
    <Box sx={{ maxWidth: 640 }}>
      <SectionHead
        title="Members"
        aside={
          <Button
            variant="text"
            onClick={() => setAdding(true)}
            disabled={candidates.length === 0}
            title={users.data && candidates.length === 0 ? 'Every user is already a member' : undefined}
          >
            Add member
          </Button>
        }
      />
      {vault.members.length === 0 ? (
        <Box sx={{ borderTop: `1px solid ${color.line}` }}>
          <EmptyLine>This vault has no members, so no device can sync it. Add one.</EmptyLine>
        </Box>
      ) : (
        <Table aria-label="Members">
          <TableHead>
            <TableRow>
              <TableCell>User</TableCell>
              <TableCell sx={{ width: 130 }}>Role</TableCell>
              <TableCell align="right" sx={{ width: 80 }} />
            </TableRow>
          </TableHead>
          <TableBody>
            {vault.members.map((member) => (
              <TableRow key={member.user}>
                <TableCell>
                  <NameLink to={`/users/${encodeURIComponent(member.user)}`}>{member.user}</NameLink>
                </TableCell>
                <TableCell>
                  <Select
                    size="small"
                    value={member.role}
                    disabled={setRole.isPending}
                    onChange={(event) => setRole.mutate({ user: member.user, role: event.target.value as Role })}
                    inputProps={{ 'aria-label': `Role of ${member.user}` }}
                    sx={{ width: 110, fontSize: 14, '& .MuiSelect-select': { py: '5px' } }}
                  >
                    {ROLES.map((role) => (
                      <MenuItem key={role} value={role}>
                        {role}
                      </MenuItem>
                    ))}
                  </Select>
                </TableCell>
                <TableCell align="right">
                  <RowAction onClick={() => setRemoving(member.user)}>Remove</RowAction>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Problem error={setRole.error} sx={{ pt: '12px' }} />
      {adding && <AddMemberDialog vault={vault.name} candidates={candidates} onClose={() => setAdding(false)} />}
      {removing && (
        <ConfirmDialog
          title={`Remove ${removing} from ${vault.name}?`}
          confirmLabel="Remove member"
          action={() => api.removeMember(vault.name, removing)}
          onClose={() => setRemoving(null)}
        >
          Their devices stop syncing this vault at once. The files already on their devices stay there.
        </ConfirmDialog>
      )}
    </Box>
  );
}

export function VaultDetailPage() {
  const name = useParams().name ?? '';
  const vaults = useVaults();
  const vault = vaults.data?.find((v) => v.name === name);
  const now = Date.now();
  return (
    <>
      <PageHeader eyebrow={<PageLink to="/vaults">Vaults</PageLink>} title={name} />
      {!vaults.data ? (
        <Box sx={{ borderTop: `1px solid ${color.ink}` }}>
          <Pending error={vaults.error} />
        </Box>
      ) : !vault ? (
        <Box sx={{ borderTop: `1px solid ${color.ink}` }}>
          <EmptyLine>There is no vault with this name.</EmptyLine>
        </Box>
      ) : (
        <>
          <Box
            sx={{
              display: 'flex',
              gap: '56px',
              borderTop: `1px solid ${color.ink}`,
              borderBottom: `1px solid ${color.line}`,
              py: '20px',
            }}
          >
            <Fact label="Files">
              <Mono>{count(vault.files)}</Mono>
            </Fact>
            <Fact label="Size">
              <Mono>{bytes(vault.bytes)}</Mono>
            </Fact>
            <Fact label="Last change">
              <span title={exactTime(vault.lastChangeAt)}>{ago(vault.lastChangeAt, now)}</span>
            </Fact>
            <Fact label="Clients">
              <Box component="span" sx={{ color: vault.clients > 0 ? color.accent : color.muted }}>
                {vault.clients > 0 ? `${plural(vault.clients, 'client')} live` : 'idle'}
              </Box>
            </Fact>
          </Box>
          <Members vault={vault} />
        </>
      )}
    </>
  );
}
