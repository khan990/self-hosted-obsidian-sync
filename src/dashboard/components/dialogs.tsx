// The dialogs that change something on the server. Each stays open and shows the server's reason when it is refused.

import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { ROLES, api } from '../api.ts';
import type { Role } from '../api.ts';
import { useChange } from '../queries.ts';
import { DialogText, FormDialog } from './bits.tsx';

// Each dialog is mounted only while open, so its fields and its error start empty every time.

export function NewUserDialog({ onClose }: { onClose(): void }) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [admin, setAdmin] = useState(false);
  const create = useChange(api.createUser);
  return (
    <FormDialog
      open
      title="New user"
      submitLabel="Create user"
      pending={create.isPending}
      error={create.error}
      onSubmit={() => create.mutate({ name: name.trim(), password, admin }, { onSuccess: onClose })}
      onClose={onClose}
    >
      <TextField
        label="Name"
        name="new-user-name"
        autoComplete="off"
        autoCapitalize="none"
        autoFocus
        value={name}
        onChange={(event) => setName(event.target.value)}
        helperText="Letters, digits, - and _"
      />
      <TextField
        label="Password"
        name="new-user-password"
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        helperText="Give it to the user; they sign in with it on each device."
      />
      <FormControlLabel
        control={<Checkbox size="small" checked={admin} onChange={(event) => setAdmin(event.target.checked)} />}
        label="Administrator"
      />
    </FormDialog>
  );
}

export function ResetPasswordDialog({ user, onClose }: { user: string; onClose(): void }) {
  const [password, setPassword] = useState('');
  const reset = useChange((next: string) => api.updateUser(user, { password: next }));
  return (
    <FormDialog
      open
      title={`Reset the password of ${user}`}
      submitLabel="Set password"
      pending={reset.isPending}
      error={reset.error}
      onSubmit={() => reset.mutate(password, { onSuccess: onClose })}
      onClose={onClose}
    >
      <DialogText>Devices that are already signed in stay signed in. The old password stops working.</DialogText>
      <TextField
        label="New password"
        name="reset-password"
        type="password"
        autoComplete="new-password"
        autoFocus
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
    </FormDialog>
  );
}

export function NewVaultDialog({ onClose, onCreated }: { onClose(): void; onCreated?(name: string): void }) {
  const [name, setName] = useState('');
  const create = useChange(api.createVault);
  return (
    <FormDialog
      open
      title="New vault"
      submitLabel="Create vault"
      pending={create.isPending}
      error={create.error}
      onSubmit={() =>
        create.mutate(name.trim(), {
          onSuccess: (vault) => {
            onClose();
            onCreated?.(vault.name);
          },
        })
      }
      onClose={onClose}
    >
      <DialogText>You become the owner of the new vault and can add members to it afterwards.</DialogText>
      <TextField
        label="Name"
        name="new-vault-name"
        autoComplete="off"
        autoCapitalize="none"
        autoFocus
        value={name}
        onChange={(event) => setName(event.target.value)}
        helperText="Letters, digits, - and _"
      />
    </FormDialog>
  );
}

export function RoleField({ value, onChange, label }: { value: Role; onChange(role: Role): void; label?: string }) {
  return (
    <TextField select label={label} value={value} onChange={(event) => onChange(event.target.value as Role)}>
      {ROLES.map((role) => (
        <MenuItem key={role} value={role}>
          {role}
        </MenuItem>
      ))}
    </TextField>
  );
}

/** Add one of `candidates` (users who are not members yet) to the vault. */
export function AddMemberDialog({ vault, candidates, onClose }: { vault: string; candidates: string[]; onClose(): void }) {
  const [user, setUser] = useState(candidates[0] ?? '');
  const [role, setRole] = useState<Role>('editor');
  const add = useChange(() => api.setMember(vault, user, role));
  return (
    <FormDialog
      open
      title={`Add a member to ${vault}`}
      submitLabel="Add member"
      pending={add.isPending}
      error={add.error}
      onSubmit={() => add.mutate(undefined, { onSuccess: onClose })}
      onClose={onClose}
    >
      <TextField select label="User" value={user} onChange={(event) => setUser(event.target.value)}>
        {candidates.map((name) => (
          <MenuItem key={name} value={name}>
            {name}
          </MenuItem>
        ))}
      </TextField>
      <RoleField label="Role" value={role} onChange={setRole} />
      <DialogText>An owner or editor can change notes. A reader receives changes and cannot send any.</DialogText>
    </FormDialog>
  );
}

/** Ask before doing something that cuts a device or a person off. */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  action,
  onClose,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  action(): Promise<unknown>;
  onClose(): void;
}) {
  const run = useChange(action);
  return (
    <FormDialog
      open
      title={title}
      submitLabel={confirmLabel}
      destructive
      pending={run.isPending}
      error={run.error}
      onSubmit={() => run.mutate(undefined, { onSuccess: onClose })}
      onClose={onClose}
    >
      <DialogText>{children}</DialogText>
    </FormDialog>
  );
}
