// The signed-in user of this browser tab. The token is kept in sessionStorage:
// it is gone when the tab is closed, and "Sign out" also ends it on the server.

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { login, logout } from '@vaultsync/core/api';

/** Empty when the server that serves the editor is the one it talks to; set in development. */
export const SERVER = process.env.NEXT_PUBLIC_VAULTSYNC_SERVER || (typeof window === 'undefined' ? '' : window.location.origin);

export interface Session {
  token: string;
  user: { name: string; admin: boolean };
}

const KEY = 'vaultsync-editor-session';
const VAULT_KEY = 'vaultsync-editor-vault';

function stored(): Session | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    const saved = raw ? (JSON.parse(raw) as Session) : null;
    return saved && typeof saved.token === 'string' && typeof saved.user?.name === 'string' ? saved : null;
  } catch {
    return null;
  }
}

export function lastVault(): string | null {
  try {
    return window.sessionStorage.getItem(VAULT_KEY);
  } catch {
    return null;
  }
}

export function rememberVault(name: string): void {
  try {
    window.sessionStorage.setItem(VAULT_KEY, name);
  } catch {
    // Storage is not available: the vault is still in the address.
  }
}

interface SessionContext {
  /** Null while signed out. `undefined` until the tab's storage has been read. */
  session: Session | null | undefined;
  /** True when the server stopped accepting the session while the editor was open. */
  ended: boolean;
  signIn(username: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  /** The server refused the token: forget it, and leave what is on screen alone. */
  expire(): void;
}

const Context = createContext<SessionContext | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [ended, setEnded] = useState(false);

  useEffect(() => setSession(stored()), []);

  const signIn = useCallback(async (username: string, password: string) => {
    const result = await login(SERVER, { username, password, device: 'web', platform: 'browser', kind: 'editor' });
    const next = { token: result.token, user: result.user };
    window.sessionStorage.setItem(KEY, JSON.stringify(next));
    setEnded(false);
    setSession(next);
  }, []);

  const signOut = useCallback(async () => {
    const current = stored();
    window.sessionStorage.removeItem(KEY);
    window.sessionStorage.removeItem(VAULT_KEY);
    setSession(null);
    if (current) await logout(SERVER, current.token).catch(() => {});
  }, []);

  const expire = useCallback(() => {
    window.sessionStorage.removeItem(KEY);
    setEnded(true);
  }, []);

  const value = useMemo(() => ({ session, ended, signIn, signOut, expire }), [session, ended, signIn, signOut, expire]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSession(): SessionContext {
  const value = useContext(Context);
  if (!value) throw new Error('useSession outside SessionProvider');
  return value;
}
