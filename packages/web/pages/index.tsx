// The editor: the sidebar, and the open note or drawing beside it.

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, createVault, listVaults } from '@vaultsync/core/api';
import type { VaultInfo } from '@vaultsync/core/api';
import { color } from '@vaultsync/ui/theme';
import { NameDialog } from '../src/components/Dialogs.tsx';
import type { NameRequest } from '../src/components/Dialogs.tsx';
import { Blank, Notice } from '../src/components/DocFrame.tsx';
import { DrawingView } from '../src/components/DrawingView.tsx';
import { NoteView } from '../src/components/NoteView.tsx';
import { QuickOpen } from '../src/components/QuickOpen.tsx';
import { Account, Frame, Sidebar, VaultSwitcher } from '../src/components/Sidebar.tsx';
import { ActionsProvider, useActions } from '../src/lib/actions.tsx';
import { kindOf } from '../src/lib/names.ts';
import { NavProvider, useNav } from '../src/lib/nav.tsx';
import type { SaveState } from '../src/lib/save.ts';
import { SERVER, lastVault, rememberVault, useSession } from '../src/lib/session.tsx';
import { VaultProvider, useVault } from '../src/lib/vault.tsx';

interface Saved {
  state: SaveState;
  at: number;
  detail?: string;
}

/** The open document, by what kind of file it is. */
function Document({ onSave }: { onSave: (state: SaveState, detail?: string) => void }) {
  const vault = useVault();
  const nav = useNav();
  const actions = useActions();
  // A drawing file that could not be read as one is shown as the text it is.
  const [asText, setAsText] = useState<string | null>(null);
  const path = nav.file;

  if (vault.status === 'error') {
    return <Blank title="This vault is not available">{vault.problem}. Choose one of your vaults from the menu at the top left.</Blank>;
  }
  if (!vault.remote) return <Blank title="Opening the vault…" />;
  if (!path) {
    return (
      <Blank title={vault.files.length === 0 ? 'An empty vault' : vault.name}>
        {vault.files.length === 0 ? 'There is nothing here yet.' : 'Choose a note or drawing from the list, or press Ctrl+K or ⌘K to find one.'}
        {vault.writable && (
          <Box sx={{ display: 'flex', gap: 1.5, mt: 2.5 }}>
            <Button variant="contained" onClick={() => actions.askNew('note')}>
              New note
            </Button>
            <Button variant="outlined" onClick={() => actions.askNew('drawing')}>
              New drawing
            </Button>
          </Box>
        )}
      </Blank>
    );
  }
  const kind = kindOf(path);
  if (kind === 'drawing' && asText !== path) {
    return <DrawingView key={path} path={path} onSave={onSave} onUnreadable={() => setAsText(path)} />;
  }
  if (kind === 'note' || kind === 'drawing') {
    return (
      <NoteView
        key={path}
        path={path}
        onSave={onSave}
        notice={kind === 'drawing' ? 'This file could not be shown as a drawing, so it is shown as text. It is not changed unless you edit it.' : undefined}
      />
    );
  }
  return <Blank title="This kind of file cannot be opened here">It syncs like every other file, and opens on your other devices.</Blank>;
}

function Workspace({ vaults, onCreateVault }: { vaults: VaultInfo[]; onCreateVault: () => void }) {
  const [saved, setSaved] = useState<Saved>({ state: 'saved', at: Date.now() });
  const [searching, setSearching] = useState(false);
  const onSave = useCallback(
    (state: SaveState, detail?: string) =>
      // The same state again is not a change; the time is that of the last accepted write.
      setSaved((before) => (before.state === state && state !== 'saved' && before.detail === detail ? before : { state, at: state === 'saved' ? Date.now() : before.at, detail })),
    [],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        // The drawing canvas has a use of its own for this key (its link box), which would take the typing.
        event.stopPropagation();
        setSearching(true);
      }
    };
    // Before the canvas or the editor can take the key for themselves.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  return (
    <>
      <Sidebar vaults={vaults} saved={saved} onSearch={() => setSearching(true)} onCreateVault={onCreateVault} />
      <Document onSave={onSave} />
      <QuickOpen open={searching} onClose={() => setSearching(false)} />
    </>
  );
}

function Editor() {
  const router = useRouter();
  const nav = useNav();
  const { session, ended, expire } = useSession();
  const queries = useQueryClient();
  const [naming, setNaming] = useState<NameRequest | null>(null);
  const token = session?.token;

  // Without a session: to the sign-in page, and back here afterwards.
  useEffect(() => {
    if (session !== null || !router.isReady || ended) return;
    const query = window.location.search;
    void router.replace(query ? { pathname: '/login', query: { next: `/${query}` } } : '/login');
  }, [session, router, ended]);

  const vaults = useQuery({
    queryKey: ['vaults', token],
    queryFn: () => listVaults(SERVER, token as string),
    enabled: Boolean(token),
  });
  useEffect(() => {
    if (vaults.error instanceof ApiError && vaults.error.kind === 'unauthorized') expire();
  }, [vaults.error, expire]);

  // No vault in the address: the one last used in this tab, else the first.
  const list = vaults.data;
  useEffect(() => {
    if (!nav.ready || nav.vault || !list || list.length === 0) return;
    const last = lastVault();
    void nav.openVault(list.some((v) => v.name === last) ? (last as string) : list[0].name);
  }, [nav, list]);
  useEffect(() => {
    if (nav.vault && list?.some((v) => v.name === nav.vault)) rememberVault(nav.vault);
  }, [nav.vault, list]);

  const askVault = useCallback(() => {
    setNaming({
      title: 'New vault',
      label: 'Name',
      hint: '1 to 64 letters, digits, - and _. You become its owner.',
      initial: '',
      action: 'Create',
      submit: async (name) => {
        try {
          const made = await createVault(SERVER, token as string, name.trim());
          await queries.invalidateQueries({ queryKey: ['vaults'] });
          await nav.openVault(made.name);
          return null;
        } catch (err) {
          if (err instanceof ApiError && err.kind === 'conflict') return 'That name is taken.';
          return err instanceof Error ? err.message : String(err);
        }
      },
    });
  }, [token, queries, nav]);

  let body = null;
  if (session && list) {
    const known = nav.vault !== null && list.some((v) => v.name === nav.vault);
    if (known) {
      body = (
        <VaultProvider key={nav.vault} name={nav.vault as string}>
          <ActionsProvider>
            <Workspace vaults={list} onCreateVault={askVault} />
          </ActionsProvider>
        </VaultProvider>
      );
    } else if (nav.vault || list.length === 0) {
      body = (
        <>
          <Frame top={<VaultSwitcher vaults={list} current={null} onCreate={askVault} />}>
            <Box sx={{ flex: '1 1 0' }} />
            <Box sx={{ px: '8px' }}>
              <Account />
            </Box>
          </Frame>
          <Blank title={nav.vault ? 'This vault is not available' : 'You have no vaults yet'}>
            {nav.vault
              ? `There is no vault “${nav.vault}” that you are a member of.${list.length > 0 ? ' Your vaults are in the menu at the top left.' : ''}`
              : 'A vault is a set of notes that syncs between your devices. Create one here, or ask an administrator to add you to one.'}
            <Box sx={{ display: 'flex', gap: 1.5, mt: 2.5 }}>
              {list.length > 0 && nav.vault && (
                <Button variant="contained" onClick={() => void nav.openVault(list[0].name)}>
                  Open {list[0].name}
                </Button>
              )}
              <Button variant={list.length > 0 && nav.vault ? 'outlined' : 'contained'} onClick={askVault}>
                New vault
              </Button>
            </Box>
          </Blank>
        </>
      );
    }
  } else if (session && vaults.error) {
    body = <Blank title="The server could not be reached">Your vaults could not be listed. Check the connection and reload.</Blank>;
  }

  return (
    <Box sx={{ height: '100vh', display: 'flex', flexDirection: 'column', bgcolor: color.ground }}>
      {ended && (
        <Notice>
          Your session has ended. What is on screen is kept, but it is no longer saved: copy anything unsaved, then{' '}
          <a href={`${router.basePath}/login/`} style={{ color: color.accent, fontWeight: 500 }}>
            sign in again
          </a>
          .
        </Notice>
      )}
      <Box sx={{ flex: '1 1 0', minHeight: 0, display: 'flex' }}>{body}</Box>
      <NameDialog request={naming} onClose={() => setNaming(null)} />
    </Box>
  );
}

export default function Home() {
  return (
    <NavProvider>
      <Editor />
    </NavProvider>
  );
}
