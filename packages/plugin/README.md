# @vaultsync/obsidian-plugin

The Obsidian plugin (plugin id `vaultsync`). It runs the sync engine from `@vaultsync/core` inside Obsidian on desktop and mobile, and provides the sign-in flow, the vault picker, the settings tab and the status bar.

Installing the plugin and publishing a release are covered in the [root README](../../README.md#obsidian-plugin). This page is about the code.

## Layout

| File | What it holds |
| --- | --- |
| `src/main.ts` | The plugin class and the settings tab. Also `ObsidianFS`, which adapts Obsidian's vault and editors to the engine. |
| `src/timers.ts` | `BackgroundTimers`: the engine's timers, set both in a worker (which keeps its pace while Obsidian is in the background) and in the page (which works where a worker does not). |
| `src/modals.ts` | The sign-in dialog, the vault picker, the merge confirmation and the first-sync progress dialog. |
| `src/settings.ts` | The settings shape, the migration from 0.1 settings, and the decision whether joining a vault needs confirmation. |
| `src/text.ts` | Wording and formatting: sizes, times, role labels, status bar text, error messages. |
| `src/activity.ts` | The "changes sent and received today" counters. |
| `src/styles.ts` | CSS, injected from code and written with Obsidian's own variables so it follows the user's theme. |
| `manifest.json` | The Obsidian manifest. Its version is bumped by `yarn release`. |
| `esbuild.config.mjs` | The build. `--watch` keeps rebuilding; `--install-into=<folder>` also copies each build there. It reads no settings itself. |

`settings.ts`, `text.ts` and `activity.ts` do not import `obsidian`. They are the package's exports, so the tests can load them with plain Node.

## Commands

Run from the repository root:

```sh
yarn build:plugin   # compile core, then bundle to packages/plugin/dist/main.js and manifest.json
yarn workspace @vaultsync/obsidian-plugin typecheck
```

To try a build, copy `dist/main.js` and `dist/manifest.json` into `<vault>/.obsidian/plugins/vaultsync/` and reload Obsidian.

## Developing

```sh
yarn dev:plugin   # rebuild on every change to the plugin or to core
```

Set `VAULTSYNC_DEV_VAULT` in the root `.env` to the folder of a vault kept for development, and every successful build is also copied into that vault's `.obsidian/plugins/vaultsync/` folder, with a `.hotreload` file beside it. With the community plugin "Hot-Reload" installed in that vault, Obsidian reloads VaultSync on each build; otherwise turn the plugin off and on in Obsidian's settings.

Only `main.js`, `manifest.json` and `.hotreload` are written there. `data.json` (the sign-in) and `sync-state.json` are never touched, a failed build copies nothing, and a folder that is not an Obsidian vault is refused. Without the variable, builds stay in `dist/`.

## Things to know

- **The release is two files.** `main.js` is one self-contained bundle whose only imports are the modules Obsidian provides (`obsidian`, `electron`, CodeMirror, Lezer). There is no `styles.css`, which is why the CSS is injected from code.
- **Erasable syntax only.** No decorators, enums or parameter properties.
- **Read and write through Obsidian's vault API**, never the file system, so Obsidian's file tree and caches see every change.
- **Keep logic out of `main.ts` and `modals.ts` where you can.** Those two files need Obsidian to run and have no automated tests. Anything that can live in a module without `obsidian` can be tested in [`packages/e2e`](../e2e).
- **The password is never stored.** Signing in exchanges it for a device token, which is kept in the plugin's own folder along with `sync-state.json`. That folder is a dot-folder and is never synced.
- **Data safety comes first.** Switching vaults discards the saved sync state, which makes every local file look new to the engine, so nothing local is deleted. Do not replace that with anything that keeps old state across vaults.
- **The layout of the dialogs** follows the Paper file "obsidian sync server", artboards "Plugin / 1" to "Plugin / 4".
