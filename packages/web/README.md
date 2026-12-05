# @vaultsync/web

The web editor: notes and drawings of a VaultSync vault in the browser, served by the server at `/app`. What it does for a user is described in the [root README](../../README.md#web-editor); how it fits beside the sync engine is in [ARCHITECTURE.md](../../ARCHITECTURE.md). This page is about the code.

It is a Next.js application with MUI, built into plain files (`dist/`). There is no Next.js server in production: the VaultSync server serves the folder.

## Layout

| Path | What it holds |
| --- | --- |
| `pages/index.tsx` | The editor: which vault and document are open (from the address), and the screens for "no vault", "no document" and the session having ended. |
| `pages/login.tsx` | Sign-in. |
| `src/lib/session.tsx` | The signed-in user of this tab (`sessionStorage`). |
| `src/lib/vault.tsx` | One `RemoteVault` connection as React state: files, status, role, what other devices changed. |
| `src/lib/nav.tsx` | The address (`?vault=…&file=…`), and finishing a save before leaving a document. |
| `src/lib/save.ts` | Autosave: 150 ms after the first unsaved change, one write at a time. |
| `src/lib/markdown-editor.ts` | Write mode: CodeMirror with the formatting drawn over the file's exact text. |
| `src/lib/excalidraw-file.ts` | Reading and writing `.excalidraw.md` in the Obsidian Excalidraw plugin's format. |
| `src/lib/names.ts` | Display names, kinds of file, conflict copies, the tree, wikilink targets. |
| `src/lib/actions.tsx` | Create, rename and delete, with their dialogs. |
| `src/components/` | Sidebar, file tree, quick open, the note and drawing views, Read mode, embeds. |
| `test/` | Tests of the plain functions in `src/lib`. Drawings saved by Obsidian go in `test/fixtures/`. |

The look comes from `@vaultsync/ui/theme`, shared with the dashboard, and follows the Paper designs "Editor / 1 Note", "Editor / 2 Drawing" and "Editor / 3 Quick open".

## Commands

From the repository root:

```sh
yarn build:web      # export into packages/web/dist; the server then serves it at /app
yarn dev:web        # http://localhost:3100/app/ with hot reload, talking to the server of `yarn dev`
yarn workspace @vaultsync/web test
```

`yarn dev:web` expects a VaultSync server on `http://localhost:8787` (set `VAULTSYNC_DEV_SERVER` for another address). In development the editor runs on its own port and calls the server across origins, which the server's CORS setting allows; built, it calls the origin that served it.

## Things to know

- **No inline script.** The server's Content-Security-Policy for `/app` allows scripts from its own origin only. The Pages Router with the webpack build emits none; the App Router and Turbopack both do. Keep `next build --webpack` and the `pages/` folder unless the policy changes with them.
- **Nothing from other origins.** Fonts come from `@fontsource`. Excalidraw's fonts are copied into `public/excalidraw/` by `copy-assets.mjs` before each build, and `EXCALIDRAW_ASSET_PATH` points there. Excalidraw also lists a public CDN as a second source for each font; the policy refuses those, which a browser's console reports once per font. Nothing is fetched from there.
- **Drawing previews** inside notes are made with Excalidraw's `exportToSvg` without embedding fonts (that needs a worker and code evaluation the policy does not allow), so a preview shows the hand-drawn font only once the page has loaded it, which happens when a drawing is opened.
- **The canvas is memoised and its callbacks never change.** Excalidraw reports a change after every one of its own renders; a render caused by that report would not end.
- **Ctrl/⌘K is caught before the canvas sees it**, because Excalidraw uses that key for its link box.
- **A drawing's texts get eight-character ids when saved.** The Obsidian plugin lists each text under a block id of exactly eight characters, which it expects to be the element's id; elements drawn in the browser have longer ones.
