// One user: their changes per machine and per vault, their devices and their vaults, and the controls an administrator has.

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { useState } from 'react';
import { useParams } from 'react-router';
import { api } from '../api.ts';
import type { Counts, UserDetail } from '../api.ts';
import {
  Aside,
  Dot,
  EmptyLine,
  Machine,
  Mono,
  NameLink,
  PageHeader,
  PageLink,
  Pending,
  Problem,
  RangeSelector,
  RowAction,
  SectionHead,
} from '../components/bits.tsx';
import { DOT_COLUMN } from '../components/ClientsTable.tsx';
import { ConfirmDialog, ResetPasswordDialog } from '../components/dialogs.tsx';
import { ago, count, exactTime, platformName, rangeWords, shortDate } from '../format.ts';
import { useChange, useUser } from '../queries.ts';
import { useRange, useSession } from '../session.tsx';
import { color } from '../theme.ts';

function CountsTable({ label, head, rows }: { label: string; head: string; rows: ({ name: string; mono?: boolean; to?: string } & Counts)[] }) {
  return (
    <Table aria-label={label}>
      <TableHead>
        <TableRow>
          <TableCell>{head}</TableCell>
          <TableCell align="right" sx={{ width: 90 }}>
            Changes
          </TableCell>
          <TableCell align="right" sx={{ width: 90 }}>
            Conflicts
          </TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.name}>
            <TableCell>{row.mono ? <Mono strong>{row.name}</Mono> : row.to ? <NameLink to={row.to}>{row.name}</NameLink> : row.name}</TableCell>
            <TableCell align="right">
              <Mono>{count(row.changes)}</Mono>
            </TableCell>
            <TableCell align="right">
              <Mono sx={{ color: row.conflicts > 0 ? color.warning : color.muted }}>{count(row.conflicts)}</Mono>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function Controls({ user }: { user: UserDetail }) {
  const { state } = useSession();
  const [dialog, setDialog] = useState<'password' | 'disable' | null>(null);
  const update = useChange((body: { admin?: boolean; disabled?: boolean }) => api.updateUser(user.name, body));
  const self = state.status === 'in' && state.user.name === user.name;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '28px', flexWrap: 'wrap' }}>
        <FormControlLabel
          sx={{ ml: '-8px', mr: 0 }}
          control={
            <Switch
              size="small"
              checked={user.admin}
              disabled={update.isPending}
              onChange={(event) => update.mutate({ admin: event.target.checked })}
            />
          }
          label="Administrator"
        />
        <FormControlLabel
          sx={{ ml: '-8px', mr: 0 }}
          control={
            <Switch
              size="small"
              color="error"
              checked={user.disabled}
              disabled={update.isPending}
              // Disabling signs every device out, so it is asked about first; enabling is not.
              onChange={(event) => (event.target.checked ? setDialog('disable') : update.mutate({ disabled: false }))}
            />
          }
          label="Disabled"
        />
        <Button variant="outlined" onClick={() => setDialog('password')}>
          Reset password
        </Button>
      </Box>
      <Problem error={update.error} />
      {dialog === 'password' && <ResetPasswordDialog user={user.name} onClose={() => setDialog(null)} />}
      {dialog === 'disable' && (
        <ConfirmDialog
          title={`Disable ${user.name}?`}
          confirmLabel="Disable user"
          action={() => api.updateUser(user.name, { disabled: true })}
          onClose={() => setDialog(null)}
        >
          {self
            ? 'This is the account you are signed in with. You will be signed out and will not be able to sign in again.'
            : `${user.name} will not be able to sign in, and all their devices are signed out and stop syncing. Their notes and history stay as they are.`}
        </ConfirmDialog>
      )}
    </Box>
  );
}

function Devices({ user, now }: { user: UserDetail; now: number }) {
  const [revoking, setRevoking] = useState<UserDetail['devices'][number] | null>(null);
  return (
    <Box>
      <SectionHead title="Devices" aside={<Aside>{user.devices.filter((d) => d.online).length} connected</Aside>} />
      {user.devices.length === 0 ? (
        <Box sx={{ borderTop: `1px solid ${color.line}` }}>
          <EmptyLine dot>{user.name} has not signed in on any device.</EmptyLine>
        </Box>
      ) : (
        <Table aria-label="Devices">
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: DOT_COLUMN }} />
              <TableCell>Machine</TableCell>
              <TableCell sx={{ width: 150 }}>Last seen</TableCell>
              <TableCell align="right" sx={{ width: 70 }} />
            </TableRow>
          </TableHead>
          <TableBody>
            {user.devices.map((device) => (
              <TableRow key={device.id}>
                <TableCell>
                  <Dot state={device.online ? 'live' : 'offline'} />
                </TableCell>
                <TableCell>
                  <Machine name={device.name} note={platformName(device.platform)} />
                </TableCell>
                <TableCell sx={{ color: device.online ? color.accent : color.muted, fontSize: 13 }} title={exactTime(device.lastSeenAt)}>
                  {device.online ? 'connected' : ago(device.lastSeenAt, now)}
                </TableCell>
                <TableCell align="right">
                  <RowAction onClick={() => setRevoking(device)}>Revoke</RowAction>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {revoking && (
        <ConfirmDialog
          title={`Revoke ${revoking.name}?`}
          confirmLabel="Revoke device"
          action={() => api.revokeDevice(revoking.id)}
          onClose={() => setRevoking(null)}
        >
          The device is signed out and stops syncing at once. Its files stay on the device, and {user.name} can sign in on it
          again with their password.
        </ConfirmDialog>
      )}
    </Box>
  );
}

export function UserDetailPage() {
  const name = useParams().name ?? '';
  const { range } = useRange();
  const detail = useUser(name, range);
  const user = detail.data;
  const now = Date.now();
  const none = `No changes ${range === 'today' ? 'today' : `in the last ${rangeWords(range)}`}.`;
  return (
    <>
      <PageHeader
        eyebrow={
          <>
            <PageLink to="/users">Users</PageLink>
            {user && ` · ${[user.admin ? 'administrator' : 'user', user.disabled ? 'disabled' : ''].filter(Boolean).join(', ')} · created ${shortDate(user.createdAt)}`}
          </>
        }
        title={user?.name ?? name}
        action={<RangeSelector />}
      />
      {!user ? (
        <Box sx={{ borderTop: `1px solid ${color.ink}` }}>
          <Pending error={detail.error} />
        </Box>
      ) : (
        <>
          <Box sx={{ borderTop: `1px solid ${color.ink}`, borderBottom: `1px solid ${color.line}`, py: '18px' }}>
            <Controls user={user} />
          </Box>
          <Box sx={{ display: 'flex', gap: '48px', alignItems: 'flex-start' }}>
            <Box sx={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '36px' }}>
              <Box>
                <SectionHead title="Changes by machine" aside={<Aside>{rangeWords(range)}</Aside>} />
                {user.byDevice.length === 0 ? (
                  <Box sx={{ borderTop: `1px solid ${color.line}` }}>
                    <EmptyLine>{none}</EmptyLine>
                  </Box>
                ) : (
                  <CountsTable
                    label="Changes by machine"
                    head="Machine"
                    rows={user.byDevice.map((d) => ({ name: d.device, mono: true, changes: d.changes, conflicts: d.conflicts }))}
                  />
                )}
              </Box>
              <Box>
                <SectionHead title="Changes by vault" aside={<Aside>{rangeWords(range)}</Aside>} />
                {user.byVault.length === 0 ? (
                  <Box sx={{ borderTop: `1px solid ${color.line}` }}>
                    <EmptyLine>{none}</EmptyLine>
                  </Box>
                ) : (
                  <CountsTable
                    label="Changes by vault"
                    head="Vault"
                    rows={user.byVault.map((v) => ({
                      name: v.vault,
                      to: `/vaults/${encodeURIComponent(v.vault)}`,
                      changes: v.changes,
                      conflicts: v.conflicts,
                    }))}
                  />
                )}
              </Box>
            </Box>
            <Box sx={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '36px' }}>
              <Devices user={user} now={now} />
              <Box>
                <SectionHead title="Vaults" aside={<Aside>memberships</Aside>} />
                {user.vaults.length === 0 ? (
                  <Box sx={{ borderTop: `1px solid ${color.line}` }}>
                    <EmptyLine>{user.name} is not a member of any vault. Add them from a vault's page.</EmptyLine>
                  </Box>
                ) : (
                  <Table aria-label="Vault memberships">
                    <TableHead>
                      <TableRow>
                        <TableCell>Vault</TableCell>
                        <TableCell align="right" sx={{ width: 100 }}>
                          Role
                        </TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {user.vaults.map((membership) => (
                        <TableRow key={membership.vault}>
                          <TableCell>
                            <NameLink to={`/vaults/${encodeURIComponent(membership.vault)}`}>{membership.vault}</NameLink>
                          </TableCell>
                          <TableCell align="right" sx={{ color: color.inkSoft }}>
                            {membership.role}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </Box>
            </Box>
          </Box>
        </>
      )}
    </>
  );
}
