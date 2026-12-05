// Creating, renaming and deleting documents, with the dialogs that ask for a name or a confirmation.
// Used by the file tree and by quick open.

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { DeleteDialog, NameDialog, explainFileError } from '../components/Dialogs.tsx';
import type { DeleteRequest, NameRequest } from '../components/Dialogs.tsx';
import { emptyDrawing } from './excalidraw-file.ts';
import { DRAWING_SUFFIX, displayName, folderOf, kindOf, pathFor } from './names.ts';
import { useNav } from './nav.tsx';
import { useVault } from './vault.tsx';

interface Actions {
  /** Create and open. Returns an error message, or null when it worked. */
  create(kind: 'note' | 'drawing', typed: string): Promise<string | null>;
  /** Ask for a name, starting in `folder`, then create and open. */
  askNew(kind: 'note' | 'drawing', folder?: string, name?: string): void;
  askRename(path: string): void;
  askDelete(path: string): void;
}

const Context = createContext<Actions | null>(null);
const encode = (text: string) => new TextEncoder().encode(text);

export function ActionsProvider({ children }: { children: ReactNode }) {
  const vault = useVault();
  const nav = useNav();
  const [naming, setNaming] = useState<NameRequest | null>(null);
  const [deleting, setDeleting] = useState<DeleteRequest | null>(null);
  const { remote } = vault;

  const create = useCallback(
    async (kind: 'note' | 'drawing', typed: string) => {
      const path = pathFor(typed, kind);
      if (!remote) return 'Not connected to the server.';
      if (!path) return 'That cannot be used as a name.';
      try {
        await nav.settle();
        await remote.create(path, encode(kind === 'drawing' ? emptyDrawing() : ''));
        await nav.openFile(path);
        return null;
      } catch (err) {
        return explainFileError(err);
      }
    },
    [remote, nav],
  );

  const askNew = useCallback(
    (kind: 'note' | 'drawing', folder = '', name = '') => {
      setNaming({
        title: kind === 'note' ? 'New note' : 'New drawing',
        label: 'Name',
        hint: 'A folder can be given too, as in Projects/Ideas.',
        initial: (folder ? `${folder}/` : '') + name,
        action: 'Create',
        submit: (name) => create(kind, name),
      });
    },
    [create],
  );

  const askRename = useCallback(
    (path: string) => {
      const drawing = kindOf(path) === 'drawing';
      const folder = folderOf(path);
      // Other kinds of file keep their ending, which is part of what is typed.
      const editable = drawing || /\.md$/i.test(path);
      const shown = editable ? displayName(path) : path.slice(folder ? folder.length + 1 : 0);
      setNaming({
        title: `Rename “${displayName(path)}”`,
        label: 'Name',
        hint: 'Include a folder to move it, as in Archive/Old name.',
        initial: folder ? `${folder}/${shown}` : shown,
        action: 'Rename',
        submit: async (name) => {
          if (!remote) return 'Not connected to the server.';
          const target = editable ? pathFor(name, drawing ? 'drawing' : 'note') : name.trim().replace(/^\/+|\/+$/g, '');
          if (!target) return 'That cannot be used as a name.';
          if (target === path) return null;
          try {
            await nav.settle();
            await remote.rename(path, target);
            if (nav.file === path) await nav.openFile(target, { replace: true });
            return null;
          } catch (err) {
            return explainFileError(err);
          }
        },
      });
    },
    [remote, nav],
  );

  const askDelete = useCallback(
    (path: string) => {
      setDeleting({
        name: displayName(path) + (kindOf(path) === 'drawing' ? DRAWING_SUFFIX.replace('.md', '') : ''),
        submit: async () => {
          const file = remote?.file(path);
          if (!remote || !file) return 'Not connected to the server.';
          try {
            await nav.settle();
            // The version in the list is the one the user is looking at.
            await remote.remove(path, remote.file(path)?.hash ?? file.hash);
            if (nav.file === path) await nav.openFile(null, { replace: true });
            return null;
          } catch (err) {
            return explainFileError(err);
          }
        },
      });
    },
    [remote, nav],
  );

  const value = useMemo(() => ({ create, askNew, askRename, askDelete }), [create, askNew, askRename, askDelete]);
  return (
    <Context.Provider value={value}>
      {children}
      <NameDialog request={naming} onClose={() => setNaming(null)} />
      <DeleteDialog request={deleting} onClose={() => setDeleting(null)} />
    </Context.Provider>
  );
}

export function useActions(): Actions {
  const value = useContext(Context);
  if (!value) throw new Error('useActions outside ActionsProvider');
  return value;
}
