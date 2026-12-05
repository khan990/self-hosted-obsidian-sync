// The small dialogs of the file tree: naming a new note or drawing, renaming, and confirming a delete.

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { RemoteVaultError } from '@vaultsync/core/remote-vault';
import { color } from '@vaultsync/ui/theme';

/** Why a create, rename or delete did not happen, in words. */
export function explainFileError(err: unknown): string {
  if (err instanceof RemoteVaultError) {
    if (err.kind === 'exists') return 'That name is taken. Nothing was changed.';
    if (err.kind === 'changed') return 'This file was changed on another device just now, so it was not deleted.';
    if (err.kind === 'read-only') return 'You can read this vault but not change it.';
    if (err.kind === 'invalid-path') return 'That cannot be used as a name.';
    if (err.kind === 'offline') return 'Not connected to the server. Try again in a moment.';
    return err.message;
  }
  return err instanceof Error ? err.message : String(err);
}

export interface NameRequest {
  title: string;
  label: string;
  hint: string;
  initial: string;
  action: string;
  /** Returns an error message to show, or null when it worked. */
  submit(name: string): Promise<string | null>;
}

export function NameDialog({ request, onClose }: { request: NameRequest | null; onClose: () => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setName(request?.initial ?? '');
    setError('');
    setBusy(false);
  }, [request]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!request || busy) return;
    setBusy(true);
    const problem = await request.submit(name);
    setBusy(false);
    if (problem) setError(problem);
    else onClose();
  }

  return (
    <Dialog open={request !== null} onClose={onClose} maxWidth="xs" fullWidth>
      <form onSubmit={submit}>
        <DialogTitle>{request?.title}</DialogTitle>
        <DialogContent>
          <TextField
            label={request?.label}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError('');
            }}
            autoFocus
            error={Boolean(error)}
            helperText={error || request?.hint}
            slotProps={{ htmlInput: { spellCheck: false } }}
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} color="secondary">
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={busy || !name.trim()}>
            {request?.action}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

export interface DeleteRequest {
  name: string;
  submit(): Promise<string | null>;
}

export function DeleteDialog({ request, onClose }: { request: DeleteRequest | null; onClose: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setError('');
    setBusy(false);
  }, [request]);

  async function confirm() {
    if (!request || busy) return;
    setBusy(true);
    const problem = await request.submit();
    setBusy(false);
    if (problem) setError(problem);
    else onClose();
  }

  return (
    <Dialog open={request !== null} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Delete “{request?.name}”?</DialogTitle>
      <DialogContent>
        <Typography sx={{ color: color.inkSoft, fontSize: 14, lineHeight: '20px' }}>
          It is removed from this vault on every device. The server keeps earlier versions for a while, but this editor cannot bring them back.
        </Typography>
        {error && (
          <Typography role="alert" sx={{ color: color.warning, fontSize: 13, lineHeight: '18px', mt: 1.5 }}>
            {error}
          </Typography>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="secondary" autoFocus>
          Cancel
        </Button>
        <Button onClick={confirm} variant="contained" color="error" disabled={busy}>
          Delete
        </Button>
      </DialogActions>
    </Dialog>
  );
}
