// Who is signed in to the dashboard, and the range of days the pages show.

import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { api, hasToken, onRefused, setToken } from './api.ts';
import type { Account } from './api.ts';
import type { RangeKey } from './format.ts';

type State =
  | { status: 'checking' }
  /** `notice` says why the sign-in form is showing again. */
  | { status: 'out'; notice?: string }
  | { status: 'in'; user: Account };

interface Session {
  state: State;
  /** Rejects with the server's reason when the sign-in is refused. */
  signIn(username: string, password: string): Promise<void>;
  signOut(): void;
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<State>(() => (hasToken() ? { status: 'checking' } : { status: 'out' }));

  const leave = useCallback(
    (notice?: string) => {
      setToken(null);
      // Nothing fetched for one account may be shown to the next.
      queryClient.clear();
      setState({ status: 'out', notice });
    },
    [queryClient],
  );

  useEffect(() => {
    onRefused({
      unauthorized: () => leave('Your session has ended. Sign in again.'),
      // The account lost the administrator flag while the dashboard was open.
      forbidden: () => {
        queryClient.clear();
        setState((now) => (now.status === 'in' ? { status: 'in', user: { ...now.user, admin: false } } : now));
      },
    });
  }, [leave, queryClient]);

  // A reload within the tab keeps the session: ask the server whose token this is.
  useEffect(() => {
    if (!hasToken()) return;
    let current = true;
    api.me().then(
      (me) => current && setState({ status: 'in', user: { name: me.name, admin: me.admin } }),
      // A 401 has already shown the sign-in form through `onRefused`.
      () => current && setState((now) => (now.status === 'checking' ? { status: 'out' } : now)),
    );
    return () => {
      current = false;
    };
  }, []);

  const session = useMemo<Session>(
    () => ({
      state,
      async signIn(username, password) {
        const answer = await api.login(username, password);
        queryClient.clear();
        setToken(answer.token);
        setState({ status: 'in', user: answer.user });
      },
      signOut() {
        // The server forgets the token; the tab forgets it whether or not that request arrives.
        void api.logout().catch(() => {});
        leave();
      },
    }),
    [state, leave, queryClient],
  );

  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession needs a SessionProvider');
  return session;
}

const RangeContext = createContext<{ range: RangeKey; setRange(range: RangeKey): void } | null>(null);

/** The range is kept while moving between pages, so a user's detail shows the range chosen on Overview. */
export function RangeProvider({ children }: { children: ReactNode }) {
  const [range, setRange] = useState<RangeKey>('today');
  const value = useMemo(() => ({ range, setRange }), [range]);
  return <RangeContext.Provider value={value}>{children}</RangeContext.Provider>;
}

export function useRange(): { range: RangeKey; setRange(range: RangeKey): void } {
  const value = useContext(RangeContext);
  if (!value) throw new Error('useRange needs a RangeProvider');
  return value;
}
