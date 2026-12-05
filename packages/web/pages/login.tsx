import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useRouter } from 'next/router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { ApiError } from '@vaultsync/core/api';
import { color, font } from '@vaultsync/ui/theme';
import { Wordmark } from '../src/components/Wordmark.tsx';
import { useSession } from '../src/lib/session.tsx';

/** What went wrong, in words. The server answers the same for an unknown name, a wrong password and a disabled account. */
function explain(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.kind === 'unauthorized') return 'Wrong username or password, or the account is disabled.';
    if (err.kind === 'throttled') return 'Too many failed sign-ins for this name. Try again in a few minutes.';
    if (err.kind === 'network') return 'The server could not be reached.';
    if (err.kind === 'bad-request') return 'Enter your username and password.';
    return `Sign-in is not available right now (${err.status}).`;
  }
  return 'Sign-in failed.';
}

export default function Login() {
  const router = useRouter();
  const { session, signIn } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Back to where the visitor wanted to go, which is only ever a place inside the editor.
  const next = typeof router.query.next === 'string' && router.query.next.startsWith('/?') ? router.query.next : '/';
  useEffect(() => {
    if (session) void router.replace(next);
  }, [session, router, next]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await signIn(username, password);
    } catch (err) {
      setError(explain(err));
      setPassword('');
      setBusy(false);
    }
  }

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2 }}>
      <Box
        component="form"
        onSubmit={submit}
        sx={{ width: '100%', maxWidth: 360, bgcolor: color.surface, border: `1px solid ${color.line}`, borderRadius: '14px', p: '28px' }}
      >
        <Wordmark />
        <Typography sx={{ fontFamily: font.display, fontSize: 26, fontWeight: 600, letterSpacing: '-0.015em', lineHeight: '32px', mt: 3 }}>
          Sign in
        </Typography>
        <Typography sx={{ color: color.inkSoft, fontSize: 14, lineHeight: '20px', mt: 0.5, mb: 3 }}>
          Your notes and drawings, with your VaultSync account.
        </Typography>
        <TextField
          label="Username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoFocus
          required
          slotProps={{ htmlInput: { autoCapitalize: 'none', spellCheck: false } }}
          sx={{ mb: 2 }}
        />
        <TextField
          label="Password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
        <Typography role="alert" sx={{ color: color.warning, fontSize: 13, lineHeight: '18px', minHeight: 18, mt: 1.5 }}>
          {error}
        </Typography>
        <Button type="submit" variant="contained" disabled={busy} fullWidth sx={{ mt: 1.5, height: 40 }}>
          Sign in
        </Button>
        <Typography sx={{ color: color.muted, fontSize: 12, lineHeight: '16px', mt: 2 }}>
          The session ends when this tab is closed, and after twelve hours.
        </Typography>
      </Box>
    </Box>
  );
}
