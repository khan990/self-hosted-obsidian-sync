This change depends on `add-user-accounts` being applied first. Groups 1 to 3 (core client and server) go in order and are covered by end-to-end tests. Group 4 sets up the web project and must come before groups 5 to 8, which build the screens and can be done in the order listed. Group 9 closes the change.

## 1. Preconditions and remote vault client (shared core)

- [x] 1.1 Confirm `add-user-accounts` is applied (sign-in, `DevicesService` with `kind` and expiry, roles in `welcome`, `GET /api/vaults`, `POST /api/vaults`, `packages/core/src/api.ts`); stop and report if it is not
- [x] 1.2 Export `conflictPath` from `packages/core/src/engine.ts` without changing its behaviour
- [x] 1.3 Add `packages/core/src/remote-vault.ts` in erasable TypeScript: connect with `hello` (`epoch: null, since: 0`), keep the head map from `welcome` and `change`, ignore invalid and dot-folder paths, reconnect with backoff and report changed paths, expose `onHeads`, `onChange` and `onStatus`, and keepalive pings like the engine
- [x] 1.4 Add `read(path)` returning bytes and hash with hash verification, using inline data from a `change` when present and the blob endpoint otherwise
- [x] 1.5 Add `write(path, content, baseHash)` with inline push up to 64 KB and blob upload above it, and the conflict path: fetch head and base, `mergeText` for text files, retry up to five rounds, otherwise write a conflict copy and return the server version
- [x] 1.6 Add `create`, `rename` and `remove` with the rules in the spec (create only on a free path, rename as create then delete, delete only the seen version), and local refusal of all writes when the role is `reader`
- [x] 1.7 End-to-end tests in `packages/e2e/test/remote-vault.test.ts`, with a `SyncEngine` device beside a `RemoteVault`: listing excludes deleted and dot-folder paths; a file created on the device appears; read returns verified content; write reaches the device; large write goes through the blob endpoint; different-line edits merge; same-line edits leave a conflict copy with the caller's text; create on a taken path is refused; rename and delete propagate; delete of a file changed meanwhile is refused; connecting and disconnecting pushes nothing; a reader cannot write

## 2. Server: editor sessions and vault clients

- [x] 2.1 Extend `DevicesService` and `POST /api/auth/login` with `kind: "editor"`: 12-hour expiry, several per user, allowed to join and push by role, listed as a connected client while connected and not among the user's devices
- [x] 2.2 Add `GET /api/vaults/:vault/clients` for members, reading `RoomsService`
- [x] 2.3 Tests (`packages/e2e/test/editor-api.test.ts`): two editor sessions for one user work together; an expired editor token gets 401 and `invalid token` on `hello`; a change from an editor session is attributed to the user and the device `web`; the clients endpoint lists connected devices for a member and answers 404 for a non-member

## 3. Server: search

- [x] 3.1 Add `SearchModule` with `GET /api/vaults/:vault/search`: membership check, query length 2 to 100, scan current text heads up to 1 MB each, case-insensitive match, snippet of about 80 characters, at most 20 results, 2-second budget with `truncated`
- [x] 3.2 Tests (same file): content match with snippet; case-insensitive; deleted and binary files excluded; 400 for a one-character query; 404 for a non-member; a reader can search; more than 20 matches gives 20 results and `truncated: true`; the data directory is unchanged after searching

## 4. Web project setup

- [x] 4.1 Spike: create `packages/web` as a Next.js project (Pages Router, see the findings in `design.md`) with `output: 'export'`, `basePath: '/app'` and `trailingSlash: true`; prove that it builds, that a page importing `@vaultsync/core/protocol`, `@vaultsync/core/merge` and `@vaultsync/core/remote-vault` compiles, and that the export works when served by Nest under `/app`; record any configuration this needed in `design.md`
- [x] 4.2 Add dependencies and the scripts `build:web` and `dev:web` (in development the editor calls a local server directly, which its CORS setting allows; a rewrite cannot carry the WebSocket)
- [x] 4.3 Move the dashboard's MUI theme to a package of its own, `@vaultsync/ui` (`packages/ui/src/theme.ts`), import it from both applications, add Source Serif 4, and bundle all fonts from `@fontsource`
- [x] 4.4 Serve `packages/web/dist` at `/app` from `server.ts` with `useStaticAssets` and a `Content-Security-Policy`; 404 when the folder is missing; test both cases
- [x] 4.5 Add the build to the Dockerfile and copy `packages/web/dist` into the runtime image
- [x] 4.6 Read the three Paper designs ("Editor / 1 Note", "Editor / 2 Drawing", "Editor / 3 Quick open") with the design tool's code export and record sizes, spacing, colours and type styles as theme values and component notes

## 5. Shell: sign-in, vaults, tree, status

- [x] 5.1 Session store (token in `sessionStorage`, user, last vault) and an API client built on `packages/core/src/api.ts` with TanStack Query; a 401 clears the session and shows sign-in while keeping any unsaved text on screen
- [x] 5.2 Sign-in page at `/app/login/` with messages for wrong credentials, a disabled account and throttling; "Sign out" in the sidebar
- [x] 5.3 Vault provider: connect `RemoteVault` for the chosen vault, expose heads, status, role and change events to the UI; vault and file in the query string with back-button support; message for a vault the user cannot access
- [x] 5.4 Sidebar: wordmark and vault switcher (roles, "no vaults yet" with create), search field, sync status with file count, "N devices live" (15-second poll of the clients endpoint) and user
- [x] 5.5 File tree from heads: ordering, expand and collapse with counts, hidden `.md`, `draw` label, conflict count, changed-elsewhere dot, selection
- [x] 5.6 Create note, create drawing, rename and delete with confirmation, including the "name is taken" and "changed elsewhere" messages; hidden for readers
- [x] 5.7 Top bar: breadcrumb, activity text, mode switch slot; read-only label for readers and while offline

## 6. Drawings

- [ ] 6.1 Have the project owner create fixture drawings in Obsidian with the Excalidraw plugin (plain, compressed, with text elements, with an embedded image) and add them under `packages/web/test/fixtures/`; read the plugin's documentation and source for the exact layout of the "Text Elements" and "Drawing" sections and note it in `design.md`
- [x] 6.2 Write `packages/web/src/lib/excalidraw-file.ts` (written and tested against files built from the documented layout; the fixtures of 6.1 are picked up by the same test once they exist): parse (plain and compressed), serialise in the file's own encoding replacing only the drawing block and the text-elements section, create an empty drawing; unit tests on the fixtures for parse, unchanged round trip, added element, preserved unknown sections and a damaged block
- [x] 6.3 Copy Excalidraw's fonts and assets into the export and set `EXCALIDRAW_ASSET_PATH`; confirm in the browser's network panel that nothing is requested from another origin
- [x] 6.4 Drawing view: load Excalidraw with a dynamic import, Draw and View modes, autosave on change through the shared save path, "Saved · opens in Obsidian as .excalidraw.md", element count, zoom; conflict copy on a concurrent change; fall back to the note editor with a notice when the file does not parse
- [ ] 6.5 Have the project owner open a drawing saved by the editor in Obsidian and confirm the round trip in both directions

## 7. Markdown editing

- [x] 7.1 Shared save controller: 150 ms throttle, one write in flight, base hash tracking, flush before navigation, `beforeunload` warning while a save is pending
- [x] 7.2 Write mode with CodeMirror and `@codemirror/lang-markdown`: heading sizes, dimmed markers hidden off the active line, list and code styling, the note column and typography from the design
- [x] 7.3 Task checkbox widgets that toggle the file text; struck-through completed tasks
- [x] 7.4 Wikilinks and links: resolution rule, Ctrl/⌘+click to open, unresolved style with "create note"
- [x] 7.5 Embeds: images from the vault, and drawing previews with `exportToSvg`, file name and "Open drawing", refreshing when the drawing's head changes
- [x] 7.6 Read mode with `react-markdown`, `remark-gfm` and the wikilink and embed plugin; confirm raw HTML is not rendered
- [x] 7.7 Statistics line (relative edit time, word count) and title block
- [x] 7.8 Remote edits: minimal-span replacement keeping cursor and scroll, merge with unsaved text through the save controller, "<device> is editing" for ten seconds, and the labelled marker at the end of the changed span

## 8. Quick open

- [x] 8.1 Palette opened by Ctrl+K, ⌘K and the sidebar field: name and path matches from the head list with highlighting, keyboard navigation, Esc
- [x] 8.2 Content matches from the search endpoint, debounced 200 ms, with snippets and highlighting, merged after name matches without duplicates
- [x] 8.3 "New note" and "New drawing" actions for the typed text; footer with result count and key hints, without "open beside"

## 9. Verification and close-out

- [ ] 9.1 (partly done: see "What was checked by hand" in `design.md`; not yet with a device running the Obsidian plugin, and not every scenario) Manual check against each Paper design at 1440 by 900, and of every scenario in `web-editor`, `web-markdown-editing` and `web-drawings` that the automated tests do not cover, with a second device running the Obsidian plugin; list what was checked in the pull request
- [x] 9.2 Confirm with the browser's network panel that the editor requests nothing from another origin, and that closing the tab leaves no vault content in browser storage
- [x] 9.3 README: a "Web editor" section (what it does and does not do, how it differs from the hosted Obsidian option, session length); `ARCHITECTURE.md`: the remote vault client and how the editor fits beside the engine
- [x] 9.4 Run `yarn typecheck`, `yarn test` and `openspec validate add-web-editor --strict`
