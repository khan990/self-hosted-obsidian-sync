// The open vault: one connection of the remote vault client, and what the
// screens need from it as React state.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { vaultClients } from '@vaultsync/core/api';
import type { Head, Role } from '@vaultsync/core/protocol';
import { RemoteVault } from '@vaultsync/core/remote-vault';
import type { RemoteFile, RemoteStatus } from '@vaultsync/core/remote-vault';
import { SERVER, useSession } from './session.tsx';

type ChangeListener = (head: Head) => void;

export interface VaultContext {
  name: string;
  /** Null until the first connection has listed the files. */
  remote: RemoteVault | null;
  files: RemoteFile[];
  status: RemoteStatus;
  /** Why the vault could not be opened, when `status` is `error`. */
  problem: string | null;
  role: Role;
  /** True when documents can be changed now: connected, and not a reader. */
  writable: boolean;
  /** Paths another device changed since the user last opened them. */
  unread: ReadonlySet<string>;
  markRead(path: string): void;
  /** Be told of every change another device makes. Returns the function that stops it. */
  onChange(listener: ChangeListener): () => void;
  /** How many devices are connected to the vault, this one included. Null until known. */
  live: number | null;
}

const Context = createContext<VaultContext | null>(null);

export function VaultProvider({ name, children }: { name: string; children: ReactNode }) {
  const { session, expire } = useSession();
  const token = session?.token;
  const [remote, setRemote] = useState<RemoteVault | null>(null);
  const [files, setFiles] = useState<RemoteFile[]>([]);
  const [status, setStatus] = useState<RemoteStatus>('connecting');
  const [problem, setProblem] = useState<string | null>(null);
  const [role, setRole] = useState<Role>('editor');
  const [unread, setUnread] = useState<ReadonlySet<string>>(new Set());
  const listeners = useRef(new Set<ChangeListener>());

  useEffect(() => {
    if (!token) return;
    setRemote(null);
    setFiles([]);
    setStatus('connecting');
    setProblem(null);
    setUnread(new Set());
    let current = true;
    const vault = new RemoteVault({
      url: SERVER,
      token,
      vault: name,
      device: 'web',
      onStatus: (next, detail) => {
        if (!current) return;
        setStatus(next);
        if (next === 'error') {
          setProblem(detail ?? 'the vault could not be opened');
          if (/token/i.test(detail ?? '')) expire();
        }
      },
      onRole: (next) => current && setRole(next),
      onHeads: () => current && setFiles(vault.files()),
      onChange: (head) => {
        if (!current) return;
        if (head.hash !== null) setUnread((before) => new Set(before).add(head.path));
        for (const listener of listeners.current) listener(head);
      },
    });
    vault.start().then(
      () => current && setRemote(vault),
      () => {},
    );
    return () => {
      current = false;
      vault.stop();
    };
  }, [name, token, expire]);

  const markRead = useCallback((path: string) => {
    setUnread((before) => {
      if (!before.has(path)) return before;
      const next = new Set(before);
      next.delete(path);
      return next;
    });
  }, []);

  const onChange = useCallback((listener: ChangeListener) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  const clients = useQuery({
    queryKey: ['clients', name, token],
    queryFn: () => vaultClients(SERVER, token as string, name),
    enabled: Boolean(token) && status === 'online',
    refetchInterval: 15_000,
  });

  const value = useMemo<VaultContext>(
    () => ({
      name,
      remote,
      files,
      status,
      problem,
      role,
      writable: status === 'online' && role !== 'reader' && remote !== null,
      unread,
      markRead,
      onChange,
      live: clients.data?.length ?? null,
    }),
    [name, remote, files, status, problem, role, unread, markRead, onChange, clients.data],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useVault(): VaultContext {
  const value = useContext(Context);
  if (!value) throw new Error('useVault outside VaultProvider');
  return value;
}
