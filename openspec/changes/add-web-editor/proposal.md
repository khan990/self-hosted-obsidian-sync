## Why

A user away from their own devices has no way to read or edit a vault: Obsidian has no web version. A small web editor served by the VaultSync server gives every user their notes and drawings in any browser, with no container per user and nothing to install. It is deliberately minimal: it edits the same files Obsidian edits and leaves everything else to Obsidian.

## What Changes

- A web editor at `/app`, written with Next.js and MUI, following the Paper designs "Editor / 1 Note", "Editor / 2 Drawing" and "Editor / 3 Quick open".
- Sign-in with a VaultSync account. The session lasts 12 hours, lives only in the browser tab, and appears in the dashboard as a client named `web`.
- Vault navigation: a switcher listing the vaults the signed-in user is a member of, with their role. A reader gets a read-only editor.
- Document navigation: a file tree with folders, a breadcrumb, wikilinks that open the linked note, and creating, renaming and deleting notes and drawings.
- A Markdown editor with a Write mode (CodeMirror: headings, lists, task checkboxes, links and wikilinks shown formatted, with the Markdown markers visible only on the line being edited) and a Read mode (rendered Markdown). Changes save and sync as the user types.
- Excalidraw drawings: `.excalidraw.md` files open in the Excalidraw canvas and are written back in the format the Obsidian Excalidraw plugin reads. A drawing embedded in a note shows as a preview with an "Open drawing" link.
- Quick open (⌘K / Ctrl+K): finds notes by name as you type and by content through a new search endpoint, and offers "New note" and "New drawing" for what was typed.
- Live changes: edits from other devices appear in the open note and the file tree. The top bar names the device that just edited the open note, and a marker shows where its last edit landed. A changed note is flagged in the tree.
- Sync status in the sidebar: connection state, number of files, and how many devices are connected to the vault.
- The editor does not keep a copy of the vault in the browser. It reads the file list and contents from the server on demand and pushes each edit with the version it started from, so the server's existing conflict rule protects every write. Concurrent edits are merged with the same three-way merge the other clients use, and an unmergeable edit is kept as a conflict copy.
- Server additions: a content search endpoint per vault, a list of the devices connected to a vault for its members, an expiring `editor` session kind, and static serving of the built editor at `/app`.

Not included in this change, although hinted at in the designs: opening a note beside another ("⌘↵ open beside"), a live cursor that follows another device keystroke by keystroke, and the "embedded in" backlink on the drawing view. See `design.md`.

## Capabilities

### New Capabilities
- `remote-vault-client`: a client in the shared core that works against a vault without a local copy: listing, reading, writing with merge and conflict copies, creating, renaming, deleting, and following live changes.
- `vault-search`: the server endpoint that searches the text of a vault's notes for its members.
- `web-editor`: the application shell at `/app`: sign-in, vault switcher, file tree, breadcrumb, quick open, sync status, read-only mode, and how it is built and served.
- `web-markdown-editing`: Write and Read modes, autosave, wikilinks, task lists, note statistics, and how remote edits appear in an open note.
- `web-drawings`: opening, editing and saving `.excalidraw.md` files compatibly with the Obsidian Excalidraw plugin, and drawing previews inside notes.

### Modified Capabilities
- `server-authentication`: gains expiring editor sessions. Added requirement only.
- `server-runtime`: gains serving the editor at `/app` and the vault-clients endpoint. Added requirements only.

## Impact

- **Depends on `add-user-accounts`.** Sign-in, tokens, roles, `GET /api/vaults` and `POST /api/vaults` come from that change. This change cannot be applied before it.
- **Independent of `add-hosted-workspaces`.** That change streams the real Obsidian and costs a container per user; this one is a light editor with fewer features. A server can offer either, both or neither.
- **Shared core** (`packages/core/src`): new `remote-vault.ts` (erasable TypeScript, runs in browsers and Node); `conflictPath` is exported from `engine.ts`. `SyncEngine` behaviour is unchanged.
- **Server** (`packages/server/src`): `SearchModule` (`GET /api/vaults/:vault/search`), `GET /api/vaults/:vault/clients`, the `editor` token kind in `DevicesService`, and `useStaticAssets` for `/app`.
- **Web** (`src/web`, new): the Next.js application, statically exported to `dist/web`.
- **Wire protocol and data directory**: unchanged. No new message, no new table or column.
- **Dependencies** (dev, bundled into the editor): `next`, `react`, `react-dom`, `@mui/material`, `@mui/material-nextjs`, `@emotion/react`, `@emotion/styled`, `@tanstack/react-query`, `codemirror` with `@codemirror/lang-markdown`, `react-markdown`, `remark-gfm`, `@excalidraw/excalidraw`, `lz-string`, `@fontsource` packages for Inter, Inter Tight, IBM Plex Mono and Source Serif 4. No new server runtime dependency.
- **Docker image**: includes the built editor.
- **Docs**: README section "Web editor", `ARCHITECTURE.md`.
