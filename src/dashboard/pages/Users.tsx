// All users, and the dialog that creates one.

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { useState } from 'react';
import { Mono, NameLink, PageHeader, Pending } from '../components/bits.tsx';
import { NewUserDialog } from '../components/dialogs.tsx';
import { count, plural, shortDate } from '../format.ts';
import { useUsers } from '../queries.ts';
import { color } from '../theme.ts';

export function UsersPage() {
  const users = useUsers();
  const [creating, setCreating] = useState(false);
  const data = users.data;
  const admins = data?.filter((u) => u.admin).length ?? 0;
  return (
    <>
      <PageHeader
        eyebrow={data ? `${plural(data.length, 'user')} · ${plural(admins, 'administrator')}` : 'Accounts'}
        title="Users"
        action={
          <Button variant="contained" onClick={() => setCreating(true)}>
            New user
          </Button>
        }
      />
      <Box sx={{ borderTop: `1px solid ${color.ink}`, pt: '12px', maxWidth: 880 }}>
        {!data ? (
          <Pending error={users.error} />
        ) : (
          <Table aria-label="Users">
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell sx={{ width: 200 }}>Role</TableCell>
                <TableCell align="right" sx={{ width: 90 }}>
                  Devices
                </TableCell>
                <TableCell align="right" sx={{ width: 130 }} title="Changes in the last 24 hours">
                  Changes, 24 h
                </TableCell>
                <TableCell align="right" sx={{ width: 140 }}>
                  Created
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.map((user) => (
                <TableRow key={user.name}>
                  <TableCell sx={{ color: user.disabled ? color.muted : color.ink }}>
                    <NameLink to={`/users/${encodeURIComponent(user.name)}`}>{user.name}</NameLink>
                  </TableCell>
                  <TableCell sx={{ color: color.inkSoft }}>
                    {[user.admin ? 'Administrator' : 'User', user.disabled ? 'disabled' : ''].filter(Boolean).join(' · ')}
                  </TableCell>
                  <TableCell align="right">
                    <Mono>{count(user.devices)}</Mono>
                  </TableCell>
                  <TableCell align="right">
                    <Mono>{count(user.changes)}</Mono>
                  </TableCell>
                  <TableCell align="right" sx={{ color: color.muted, fontSize: 13 }}>
                    {shortDate(user.createdAt)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Box>
      {creating && <NewUserDialog onClose={() => setCreating(false)} />}
    </>
  );
}
