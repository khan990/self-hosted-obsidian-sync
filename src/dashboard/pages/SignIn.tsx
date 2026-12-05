// What the dashboard shows until an administrator has signed in.

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Problem } from '../components/bits.tsx';
import { Wordmark } from '../components/Shell.tsx';
import { useSession } from '../session.tsx';
import { color } from '../theme.ts';

function Centered({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 3 }}>
      <Box sx={{ width: 340, display: 'flex', flexDirection: 'column', gap: '36px', pb: '10vh' }}>
        <Wordmark />
        {children}
      </Box>
    </Box>
  );
}

export function SignIn({ notice }: { notice?: string }) {
  const { signIn } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    // On success this page is replaced, so only a refusal is handled here.
    signIn(username.trim(), password).catch((refused: unknown) => {
      setError(refused);
      setPending(false);
    });
  };

  return (
    <Centered>
      <Box component="form" onSubmit={submit} noValidate sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '6px', pb: 1 }}>
          <Typography variant="h1">Sign in</Typography>
          <Typography variant="body2" sx={{ color: error ? color.muted : notice ? color.inkSoft : color.muted }}>
            {(!error && notice) || 'The dashboard is for administrators of this server.'}
          </Typography>
        </Box>
        <TextField
          label="Username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          autoFocus
          value={username}
          onChange={(event) => setUsername(event.target.value)}
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <Problem error={error} />
        <Button type="submit" variant="contained" disabled={pending || !username.trim() || !password} sx={{ alignSelf: 'flex-start' }}>
          Sign in
        </Button>
      </Box>
    </Centered>
  );
}

/** A user without the administrator flag has signed in: say so, and show nothing else. */
export function NotAdministrator({ name }: { name: string }) {
  const { signOut } = useSession();
  return (
    <Centered>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Typography variant="h2" component="h1">
          {name} is not an administrator
        </Typography>
        <Typography variant="body1" sx={{ color: color.inkSoft, lineHeight: '20px' }}>
          The dashboard is for administrators of this server. Ask an administrator to change this account, or sign in with
          another one.
        </Typography>
        <Button variant="outlined" onClick={signOut} sx={{ alignSelf: 'flex-start', mt: 1 }}>
          Sign out
        </Button>
      </Box>
    </Centered>
  );
}

export function Checking() {
  return <Box sx={{ minHeight: '100vh' }} />;
}
