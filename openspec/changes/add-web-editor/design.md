## Context

VaultSync has a NestJS server, an Obsidian plugin and a headless client, all sharing `packages/core/src`. The `add-user-accounts` change (planned, not yet applied) adds accounts, device tokens with a `kind` and optional expiry, roles per vault (owner, editor, reader), `GET /api/vaults`, `POST /api/vaults`, an admin API and a React + MUI dashboard bundled by esbuild and served at `/admin`. This design assumes that change is applied first.

The project owner asked for a minimal web editor in Next.js and MUI, matching three Paper designs in the file "obsidian sync server": "Editor / 1 Note", "Editor / 2 Drawing" and "Editor / 3 Quick open". Required features: a Markdown editor, Excalidraw, document search, document navigation, vault navigation for the signed-in user's vaults, and what the designs show.

What exists and can be reused, from reading the code:

- The server already exposes everything needed to read and write a vault without a local copy: `hello` with `since: 0` returns every head (path, hash, size, mtime, device); `GET /v/<vault>/blob/<hash>` returns contents; `push` replaces a head only when it names the current one and otherwise answers `reject: conflict` with the current head; `change` messages announce every accepted change with the device that made it.
- `packages/core/src/merge.ts` (`mergeText`, `decodeText`, `isTextPath`), `packages/core/src/hash.ts` (`sha256` on WebCrypto) and `packages/core/src/protocol.ts` run in a browser unchanged.
- `SyncEngine` assumes a complete local copy: its scan treats a tracked file that is missing locally as deleted. It must not be pointed at a partial copy.

Constraints: the wire protocol and the data directory are compatibility surfaces; data safety comes first; `packages/core/src` may use only erasable TypeScript; sync behaviour needs end-to-end tests in `packages/e2e/test/sync.test.ts`.

## Goals / Non-Goals

**Goals:**

- A user signs in from any browser and reads and edits the notes and drawings of the vaults they are a member of.
- Edits made in the browser reach other devices as fast as edits from the plugin, and edits from other devices appear in the browser without a reload.
- No write from the browser can overwrite a version it has not seen, and no concurrent edit is lost.
- A drawing saved in the browser opens in Obsidian's Excalidraw plugin, and the other way round.
- Nothing of the vault remains on the computer after the tab is closed.
- No wire protocol change and no data directory change.

**Non-Goals:**

- Obsidian plugin compatibility, canvas files, graph view, tags pane, backlinks pane, templates, or any Obsidian feature not listed in the proposal.
- Opening two documents side by side. The "⌘↵ open beside" hint in the quick-open design is left out of the build.
- A live cursor that follows another device keystroke by keystroke. That needs a new protocol message; this change shows the device name and where its last edit landed, using data the protocol already carries.
- The "embedded in <note>" backlink on the drawing view.
- Images and other embedded files inside a drawing. Existing ones are preserved when saving; adding new ones is not offered.
- Working offline. Without a connection the editor is read-only for what is already loaded.
- A phone layout and a dark theme.
- Uploading attachments. Images referenced by a note are displayed; adding new ones is not offered.
- A search index. Search scans note contents on request (D6).
- Automated browser tests. The core client and the server endpoints are tested end to end in Node; the user interface is checked by hand against the designs.

## Decisions

### D1. Next.js as a static export, served by the existing server

`src/web` is a Next.js App Router project built with `output: 'export'`, `basePath: '/app'` and `trailingSlash: true` into `dist/web`. Nest serves it with `app.useStaticAssets(webDir, { prefix: '/app' })`, exactly as the dashboard is served. There is one process and one container, and a server built without the editor answers 404 at `/app` while everything else works.

The editor is a client application: it holds a WebSocket, CodeMirror and Excalidraw, and the token lives in the browser. Server rendering would add a second runtime with nothing to render. A static export cannot have routes for arbitrary note paths, so there are two pages, `/app/` (the editor) and `/app/login/`, and the open vault and document are kept in the query string (`/app/?vault=research&file=Projects/Field%20notes.md`), which keeps links shareable and the back button working.

*Alternative considered:* a Next.js server in its own container. Rejected: doubles the deployment for no user-visible gain, and conflicts with the "sync and admin panel are enough" default.

### D2. No vault copy in the browser: a "remote vault" client in the shared core

`packages/core/src/remote-vault.ts` adds `RemoteVault`, a client for working on a vault that is not stored locally:

- **Connect:** `hello` with `epoch: null, since: 0`; the `welcome` gives every head, which is the file list. It keeps a map of path to head and applies each `change` to it. On reconnect it does the same again and reports which paths changed meanwhile.
- **Read:** fetch the blob for a path's head hash, verify it against the hash, return bytes and the hash.
- **Write:** `write(path, content, baseHash)` pushes with `parent: baseHash`. Content up to 64 KB travels inline; larger content is uploaded to the blob endpoint first.
- **On `reject: conflict`:** fetch the current head and the base; for text files run `mergeText(base, mine, theirs)` and push the merge on top of the new head, up to five rounds. When the merge overlaps, the file is not text, or the base is no longer available, write the caller's version to a conflict copy named by the existing `conflictPath` rule, and return the server's version for the original path. The caller's content is never dropped.
- **Create, rename, delete:** create is a write with `parent: null` (a `conflict` reject means the path already exists and is reported as such, not merged). Rename pushes the new path, then deletes the old one with its head as parent. Delete pushes a null hash with the head as parent; if the file changed meanwhile the delete is refused and reported, in line with "an edit beats a delete".
- **Events:** `onHeads` (file list changed), `onChange(head)` (one path changed, with the device), `onStatus`.

It never scans, never infers deletions and keeps no persistent state, so the mass-delete and epoch rules of the engine do not arise: it only ever pushes what the user explicitly did, each time naming the version it saw.

It is written in erasable TypeScript in `packages/core/src`, so the end-to-end tests drive it in Node against a real server beside `SyncEngine` devices, which is where the safety properties are proved.

*Alternatives considered:* running `SyncEngine` over IndexedDB. Rejected: the first open would download the whole vault, attachments included, and leave it on a borrowed computer; and the engine's scan makes a partial copy dangerous. A REST file API on the server: rejected, it would duplicate what the protocol already does and bypass the tested push path.

### D3. Editor sessions: expiring, tab-scoped, visible as a client

Sign-in calls `POST /api/auth/login` with `kind: "editor"` and the device name `web`. `DevicesService` gains this kind: it expires 12 hours after issue like `web` (dashboard) tokens, any number may exist per user, it may join vaults and push like a device, and it is listed as a connected client while connected but not among the user's registered devices. The token is kept in `sessionStorage`, so closing the tab ends the session on that computer, and "Sign out" revokes it on the server.

Changes pushed from the editor are attributed to the user and the device `web`, which is what the sidebar in the design shows ("web · mira").

### D4. Autosave with the same throttle as the plugin

While a document is dirty the editor writes it 150 ms after the first unsaved change and again every 150 ms while typing continues, one write in flight at a time. The base hash for each write is the hash returned by the previous successful write or read. This matches the engine's push throttle, so other devices see browser edits as quickly as plugin edits. Leaving a document or closing the tab flushes a pending write first (`beforeunload` shows the browser's prompt while a write is pending).

### D5. Remote edits in an open note

When a `change` arrives for the open note from another device:

- If the editor has no unsaved text, the new content replaces the old by changing only the differing span between common prefix and common suffix, so the cursor and scroll position stay put. This is the approach `ObsidianFS.writeThroughEditor` already uses in the plugin.
- If there is unsaved text, the next autosave is rejected with `conflict` and D2's merge runs; the merged text is applied to the editor the same way.
- The top bar shows "<device> is editing" for ten seconds after the last remote change to the open note, and a marker with the device name is drawn at the end of the changed span until the user's next keystroke or ten seconds pass. Both use only the `device` field of the `change` message.
- In the file tree, a note changed by another device since the user last opened it shows a dot.

### D6. Search: names in the browser, contents on the server

Quick open filters the file list in memory for name and path matches, which is instant. For content matches it calls `GET /api/vaults/:vault/search?q=<text>`, debounced by 200 ms:

- Members of the vault only (any role); 404 for non-members, as for blobs.
- The server reads the current head of every text file (`.md`, `.markdown`, `.txt`) up to 1 MB each, does a case-insensitive substring search, and returns at most 20 results as `{path, mtime, snippet}` with about 80 characters around the first match.
- `q` must be 2 to 100 characters. A scan is abandoned after 2 seconds and returns what it has with `truncated: true`.

There is no index and nothing new in the data directory. A linear scan is adequate for personal vaults (hundreds to a few thousand notes); the endpoint's shape allows an SQLite full-text index to replace the scan later without changing clients.

*Alternative considered:* downloading every note into the browser and searching there. Rejected for the same reason as D2.

### D7. Markdown: CodeMirror for writing, a renderer for reading

- **Write mode:** CodeMirror 6 with `@codemirror/lang-markdown`. A small set of decorations gives the look in the design: heading sizes; Markdown markers (`#`, `**`, `[[`, list and task syntax) dimmed and hidden except on the line holding the cursor; task items drawn as checkboxes that toggle `[ ]` and `[x]`; wikilinks and links coloured and opened with Ctrl/⌘+click; `![[name.excalidraw]]` embeds replaced by a drawing preview (D9). The document in CodeMirror is always the exact file text.
- **Read mode:** `react-markdown` with `remark-gfm` and a small plugin for wikilinks and embeds. Raw HTML in notes is not rendered, which is the library's default and avoids script injection from note content.
- Wikilink resolution follows Obsidian's basic rule: `[[Name]]` opens the note whose file name is `Name.md` anywhere in the vault, preferring the shortest path; `[[Folder/Name]]` matches the path; an unresolved link offers to create the note.
- The header shows "Edited <relative time>" from the head's `mtime` and a word count of the current text.

Front matter, tables, code blocks, footnotes and block quotes are displayed with syntax colouring in Write mode and rendered in Read mode; callouts, Dataview, embeds of other notes and other Obsidian extensions are shown as plain text.

### D8. Drawings: Excalidraw's own component, the plugin's file format

`@excalidraw/excalidraw` (MIT) provides the canvas, toolbar, style panel and zoom shown in the design; the MUI shell around it supplies the breadcrumb, the Draw/View switch (Excalidraw's view mode) and the saved state.

The file format is the Obsidian Excalidraw plugin's `.excalidraw.md`: front matter with `excalidraw-plugin: parsed`, a "Text Elements" section, and a "Drawing" section holding the scene as a `json` or `compressed-json` code block (LZ-String base64, wrapped in lines). `src/web/lib/excalidraw-file.ts` parses and writes it:

- Reading accepts both the plain and the compressed block.
- Writing replaces only the scene block and the "Text Elements" section, in the same encoding the file used, and leaves every other byte of the file as it was, including front matter and sections this editor does not understand (such as embedded files).
- A file that does not parse opens as plain Markdown in the note editor with a notice, and is never rewritten as a drawing.
- A new drawing is created as `<name>.excalidraw.md` with the compressed encoding and an empty scene.

Saves use the same autosave path as notes (D4), on Excalidraw's change callback. A drawing is not a mergeable text file for editing purposes: on a concurrent change the browser's version becomes a conflict copy, as for binary files.

Excalidraw loads fonts and other assets at run time; they are copied into the export and `EXCALIDRAW_ASSET_PATH` points at `/app/`, so the editor makes no request to another origin.

The details of the format are taken from the plugin's documentation and source during implementation and pinned down with fixture files created in Obsidian (task 6.1), because a mistake here would produce files Obsidian cannot open.

### D9. Drawing previews inside notes

An embed `![[name.excalidraw]]` (with or without the `.md` suffix) is resolved like a wikilink, the file is read and parsed, and Excalidraw's `exportToSvg` renders it into a bordered frame with the file name and an "Open drawing" link, as in the design. The preview refreshes when the drawing's head changes.

### D10. Vault and document navigation

- The vault switcher lists `GET /api/vaults`; choosing one reconnects `RemoteVault` to it. The last vault is remembered in `sessionStorage`. With `reader` role (from `welcome.role`) the editor is read-only: no autosave, no create, rename or delete, and a "Read only" label.
- The tree is built from the head paths: folders first, then files, both alphabetical; folders are collapsed by default except the one holding the open document; a collapsed folder shows its file count. `.md` is hidden from names; drawings carry a `draw` label; a file with a conflict copy beside it shows the number of copies; dot-folders are not shown.
- Row actions: new note, new drawing, rename, delete (with confirmation). Empty folders are not synced by VaultSync, so a folder exists only while it holds a file; "new note" takes a path.
- Quick open (⌘K / Ctrl+K, and the sidebar field): name matches first, content matches after, then "New note" and "New drawing" for the typed text; arrow keys and Enter; Esc closes.
- Sidebar status: connection state from `RemoteVault`, the file count from the head list, and "N devices live" from `GET /api/vaults/:vault/clients`, polled every 15 seconds.

### D11. Vault clients endpoint

`GET /api/vaults/:vault/clients` returns the devices currently connected to that vault as `{device, user, platform}` for any member, 404 for non-members. It reads `RoomsService` and stores nothing. The admin API already exposes connected clients, but only to administrators and for all vaults.

### D12. One theme, shared with the dashboard

The MUI theme that carries the Paper palette and typography is defined for the dashboard by `add-user-accounts`. It moves to `src/ui/theme.ts` and both applications import it; the editor adds Source Serif 4 for note text. Exact sizes, spacing and colours for each screen are read from the Paper file with the design tool's export at implementation time, not from screenshots.

### D13. Build and layout

- `src/web/` holds `next.config.mjs`, `tsconfig.json`, `app/` (the two pages and the layout), `components/`, and `lib/`. The root `tsconfig.json` excludes it, as it does `packages/server/src`.
- Scripts: `build:web` (`next build src/web`, then copy the export to `dist/web`), `dev:web` (Next's dev server with `/api`, `/v` and `/ws` proxied to a local VaultSync server through rewrites that apply in development only).
- The Dockerfile's build stage runs `build:web` and the runtime stage copies `dist/web`.
- The editor is served with a `Content-Security-Policy` limited to its own origin, with the allowances Excalidraw and MUI need (inline styles, `blob:` and `data:` images, `wasm-unsafe-eval` if Excalidraw requires it), set from what the first working build actually needs.

## Risks / Trade-offs

- [The `.excalidraw.md` format belongs to a third-party plugin and can change] → Write only the scene and text-elements sections and preserve the rest; keep fixtures from real Obsidian files in the tests; a file that does not parse is never rewritten.
- [A drawing edited in two places at once produces a conflict copy rather than a merge] → Same behaviour as any non-text file today; the copy is visible in the tree with a conflict label.
- [Content search scans every note on each query] → Limits on query length, file size, results and time; debounced in the client; replaceable by an index behind the same endpoint.
- [Autosave every 150 ms creates many versions] → Already true of the plugin; hourly compaction exists for exactly this.
- [Next.js importing `packages/core/src/*.ts` with explicit `.ts` extensions, and static export with a base path, may need configuration] → Task 4.1 is a spike that proves the build and the import path before any feature work.
- [Next.js, MUI, CodeMirror and Excalidraw make a large bundle] → Excalidraw is loaded only when a drawing or a drawing preview is shown (dynamic import); the editor is not part of the plugin bundle.
- [A token in `sessionStorage` can be read by script on the origin] → Only bundled first-party code runs there, the CSP allows no external scripts, note HTML is never rendered, and the session expires after 12 hours.
- [Large vaults: a `welcome` with every head is big] → One message of roughly 150 bytes per file; ten thousand files is about 1.5 MB, which exceeds nothing on the server side but is noted as the practical ceiling for this editor.
- [No automated browser tests] → The data path, where loss could happen, is covered end to end in Node; the UI is verified by hand against the three designs, with the checklist in the tasks.

## Migration Plan

Additive. A server upgraded to a build that includes the editor serves it at `/app`; nothing else changes and no data is migrated.

**Rollback:** deploy a build without `dist/web`, or the previous version. `/app` answers 404. Editor sessions in the `devices` table expire on their own; an older server ignores the `editor` kind.

## Open Questions

- Is leaving out "open beside" acceptable for the first version? It is assumed so; it is the one visible design element not built.
- Should the editor be on by default whenever it is built, as designed here, or behind a setting such as `VAULTSYNC_WEB_EDITOR=off`? On by default is assumed, since it costs nothing while unused.
- The 12-hour session and the 150 ms autosave are taken from existing behaviour (dashboard sessions and the plugin's throttle); say if either should differ for the editor.
