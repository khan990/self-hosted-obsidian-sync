// The vault's files as a tree, as in the design "Editor / 1 Note": 30 px rows,
// folders with a chevron and a count when closed, the open document highlighted.

import { useEffect, useMemo, useState } from 'react';
import type { MouseEvent } from 'react';
import Box from '@mui/material/Box';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { color, font } from '@vaultsync/ui/theme';
import { useActions } from '../lib/actions.tsx';
import { buildTree, folderOf } from '../lib/names.ts';
import type { TreeNode } from '../lib/names.ts';
import { useNav } from '../lib/nav.tsx';
import { useVault } from '../lib/vault.tsx';
import { Chevron } from './Wordmark.tsx';

const row = {
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  height: 30,
  flexShrink: 0,
  borderRadius: '6px',
  pr: '8px',
  border: 0,
  background: 'none',
  width: '100%',
  textAlign: 'left',
  cursor: 'pointer',
  fontFamily: font.body,
  fontSize: 14,
  lineHeight: '18px',
  '&:hover': { backgroundColor: 'rgba(35, 40, 43, 0.04)' },
  '&:focus-visible': { outline: `2px solid ${color.accent}`, outlineOffset: -2 },
} as const;

const label = { flex: '1 1 0', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const;
const tag = { color: color.muted, fontFamily: font.mono, fontSize: 12, lineHeight: '16px', flexShrink: 0 } as const;

/** Every folder on the way to a path. */
function ancestors(path: string): string[] {
  const out: string[] = [];
  for (let at = folderOf(path); at; at = folderOf(at)) out.push(at);
  return out;
}

export function FileTree() {
  const vault = useVault();
  const nav = useNav();
  const actions = useActions();
  const tree = useMemo(() => buildTree(vault.files), [vault.files]);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [menu, setMenu] = useState<{ x: number; y: number; node: TreeNode | null } | null>(null);

  // The folder of the open document is shown; what the user opened or closed otherwise stays as it is.
  useEffect(() => {
    if (!nav.file) return;
    setOpen((before) => new Set([...before, ...ancestors(nav.file as string)]));
  }, [nav.file]);

  const toggle = (path: string) =>
    setOpen((before) => {
      const next = new Set(before);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const context = (event: MouseEvent, node: TreeNode | null) => {
    if (!vault.writable) return;
    event.preventDefault();
    event.stopPropagation();
    setMenu({ x: event.clientX, y: event.clientY, node });
  };

  const render = (nodes: TreeNode[], depth: number) =>
    nodes.map((node) => {
      // 8 px at the top level, and 20 px more for each level below, as in the design.
      const indent = 8 + depth * 20;
      if (node.type === 'folder') {
        const expanded = open.has(node.path);
        return (
          <Box key={`d:${node.path}`} sx={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
            <Box
              component="button"
              type="button"
              aria-expanded={expanded}
              onClick={() => toggle(node.path)}
              onContextMenu={(e: MouseEvent) => context(e, node)}
              sx={{ ...row, pl: `${indent}px`, color: color.ink, fontWeight: expanded ? 500 : 400 }}
            >
              <Box sx={{ width: 14, display: 'flex', justifyContent: 'center', flexShrink: 0 }}>
                <Chevron open={expanded} />
              </Box>
              <Box sx={label}>{node.name}</Box>
              {!expanded && <Box sx={tag}>{node.count}</Box>}
            </Box>
            {expanded && render(node.children, depth + 1)}
          </Box>
        );
      }
      const selected = node.path === nav.file;
      return (
        <Box
          key={`f:${node.path}`}
          component="button"
          type="button"
          aria-current={selected ? 'page' : undefined}
          title={node.path}
          onClick={() => void nav.openFile(node.path)}
          onContextMenu={(e: MouseEvent) => context(e, node)}
          sx={{
            ...row,
            // Files line up with the names of the folders beside them, past the chevron.
            pl: `${indent + 20}px`,
            color: selected ? color.ink : color.inkSoft,
            fontWeight: selected ? 500 : 400,
            backgroundColor: selected ? color.selected : 'transparent',
            '&:hover': { backgroundColor: selected ? color.selected : 'rgba(35, 40, 43, 0.04)' },
          }}
        >
          <Box sx={label}>{node.name}</Box>
          {node.conflicts > 0 && (
            <Box sx={{ color: color.warning, fontSize: 12, lineHeight: '16px', flexShrink: 0 }}>
              {node.conflicts} {node.conflicts === 1 ? 'conflict' : 'conflicts'}
            </Box>
          )}
          {node.kind === 'drawing' && <Box sx={tag}>draw</Box>}
          {vault.unread.has(node.path) && !selected && (
            <Box aria-label="changed on another device" sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: color.warning, flexShrink: 0 }} />
          )}
        </Box>
      );
    });

  const target = menu?.node ?? null;
  const folder = target ? (target.type === 'folder' ? target.path : folderOf(target.path)) : '';
  const close = () => setMenu(null);

  return (
    <Box
      component="nav"
      aria-label="Files"
      onContextMenu={(e: MouseEvent) => context(e, null)}
      sx={{ display: 'flex', flexDirection: 'column', gap: '1px', flex: '1 1 0', minHeight: 0, overflowY: 'auto', mx: '-4px', px: '4px' }}
    >
      {render(tree, 0)}
      {vault.remote && vault.files.length === 0 && (
        <Box sx={{ color: color.muted, fontSize: 13, lineHeight: '18px', px: '8px', py: '6px' }}>
          This vault is empty.{vault.writable ? ' Create the first note below.' : ''}
        </Box>
      )}
      <Menu
        open={menu !== null}
        onClose={close}
        anchorReference="anchorPosition"
        anchorPosition={menu ? { top: menu.y, left: menu.x } : undefined}
      >
        <MenuItem
          onClick={() => {
            close();
            actions.askNew('note', folder);
          }}
        >
          New note{folder ? ` in ${folder}` : ''}
        </MenuItem>
        <MenuItem
          onClick={() => {
            close();
            actions.askNew('drawing', folder);
          }}
        >
          New drawing{folder ? ` in ${folder}` : ''}
        </MenuItem>
        {target?.type === 'file' && [
          <MenuItem
            key="rename"
            onClick={() => {
              close();
              actions.askRename(target.path);
            }}
          >
            Rename
          </MenuItem>,
          <MenuItem
            key="delete"
            sx={{ color: color.error }}
            onClick={() => {
              close();
              actions.askDelete(target.path);
            }}
          >
            Delete
          </MenuItem>,
        ]}
      </Menu>
    </Box>
  );
}
