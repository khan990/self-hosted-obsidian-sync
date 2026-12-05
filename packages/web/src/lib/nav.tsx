// Which vault and document are open is part of the address (`?vault=…&file=…`),
// so a reload, the back button and a copied link all lead to the same place.
// Before the address changes, the open document is given the chance to finish saving.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import { useRouter } from 'next/router';

type Flush = () => Promise<void>;

interface Nav {
  ready: boolean;
  vault: string | null;
  file: string | null;
  /** Open a document of the current vault, or none. */
  openFile(path: string | null, options?: { replace?: boolean }): Promise<void>;
  openVault(name: string): Promise<void>;
  /** The open document registers how to finish saving, and whether it has anything unsaved. */
  guard(flush: Flush, busy: () => boolean): () => void;
  /** Finish saving the open document. Awaited before anything that leaves it. */
  settle(): Promise<void>;
}

const Context = createContext<Nav | null>(null);

const one = (value: string | string[] | undefined): string | null => (typeof value === 'string' && value ? value : null);

export function NavProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const current = useRef<{ flush: Flush; busy: () => boolean } | null>(null);

  const settle = useCallback(async () => {
    await current.current?.flush();
  }, []);

  const go = useCallback(
    async (query: Record<string, string>, replace = false) => {
      await settle();
      await (replace ? router.replace : router.push)({ pathname: '/', query }, undefined, { shallow: true });
    },
    [router, settle],
  );

  const vault = one(router.query.vault);
  const file = one(router.query.file);

  const openFile = useCallback(
    (path: string | null, options?: { replace?: boolean }) => go({ ...(vault ? { vault } : {}), ...(path ? { file: path } : {}) }, options?.replace),
    [go, vault],
  );
  const openVault = useCallback((name: string) => go({ vault: name }), [go]);

  const guard = useCallback((flush: Flush, busy: () => boolean) => {
    const entry = { flush, busy };
    current.current = entry;
    return () => {
      if (current.current === entry) current.current = null;
    };
  }, []);

  // Closing the tab cannot wait for a save; the browser asks first while one is pending.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (current.current?.busy()) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const value = useMemo(
    () => ({ ready: router.isReady, vault, file, openFile, openVault, guard, settle }),
    [router.isReady, vault, file, openFile, openVault, guard, settle],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useNav(): Nav {
  const value = useContext(Context);
  if (!value) throw new Error('useNav outside NavProvider');
  return value;
}
