## Context

What exists today, per package:

| Package | Scripts | How a change gets into a running system |
|---|---|---|
| `core` | `build`, `typecheck` | Rebuild by hand; everything else uses its `dist`. |
| `server` | `build`, `typecheck`, `start` | Rebuild, stop, start. |
| `dashboard` | `build`, `typecheck` | Rebuild, reload the page (the server reads the files from disk on each request). |
| `plugin` | `build`, `typecheck` | Rebuild, copy two files into a vault by hand, reload the plugin in Obsidian. |
| `cli` | `typecheck`, `start` | Runs from source; stop and start. |

Neither `@nestjs/cli`, `nodemon`, `concurrently` nor `tsx` is installed. The owner tried NestJS's watch mode and found it does not work here. That mode (`nest start --watch`; Nest has no command called `serve`) is part of `@nestjs/cli`. Even with it installed, it would watch only the server's own source: the server imports `@vaultsync/core` from that package's compiled output, so an edit to the sync protocol or the settings would not restart anything.

The server is ESM, compiled by `tsc` with `rewriteRelativeImportExtensions`, and reads `.env` from the folder it is started in. Node is 26, which has `--watch`.

## Goals / Non-Goals

**Goals:**

- One command gives a running server and dashboard that follow edits in `core`, `server` and `dashboard`.
- The plugin and the client can be worked on the same way.
- Works from a fresh clone after `yarn install` and a `.env`, on macOS, Linux and Windows.
- No new dependency, and no second way of compiling anything: development uses the same `tsc` and esbuild configurations as the release builds.
- The package for the headless client is named after what it is.

**Non-Goals:**

- Hot module replacement or live reload in the browser. The dashboard's Content-Security-Policy allows connections to its own origin only, which rules out esbuild's live-reload channel; reloading the page by hand is kept.
- A separate development server or proxy for the dashboard. It is served by the real server, as in production.
- Reloading the plugin inside Obsidian. Obsidian has no command-line way to do that; the build is put where a reload picks it up.
- Debugger configuration for particular editors.
- Running the tests in watch mode.
- Renaming the `yarn client` command, the `client` settings section, or anything a user of the client types.

## Decisions

### D1. Node's `--watch`, `tsc --watch` and esbuild's watch mode, run by one small script

`scripts/dev.mjs` starts the watchers as child processes and shows their output with a prefix per part (`[core]`, `[server]`, `[dashboard]`, `[plugin]`, `[client]`).

- **core:** `tsc -p packages/core --watch --preserveWatchOutput`.
- **server, compile:** `tsc -p packages/server --watch --preserveWatchOutput`.
- **server, run:** `node --watch packages/server/dist/main.js`. Node restarts the process when the entry file or any module it imported changes, which includes the compiled `core` files the server loaded. No folder watching is needed, so it behaves the same on every platform.
- **dashboard and plugin:** their own `esbuild.config.mjs --watch`, using esbuild's `context().watch()`.
- **client:** `node --watch packages/headless-client/src/main.ts <arguments>`.

The script does one ordinary build of what is needed before it starts the watchers, so the server never starts against missing or stale output.

*Alternatives considered:* `@nestjs/cli` with `nest start --watch`, which is what the owner reached for. Rejected as the mechanism: it adds a large development dependency (it brings webpack and its own copy of TypeScript), it needs its own configuration file to agree with `tsconfig.json`, and it cannot see changes in `core`, which is where the protocol and the settings live. `concurrently` plus `nodemon`: two dependencies to do what about a hundred lines and Node itself already do.

### D2. Commands

| Command | Runs |
|---|---|
| `yarn dev` | core, server (compile and run), dashboard |
| `yarn dev:plugin` | core, plugin |
| `yarn dev:client <arguments>` | core, client |
| `yarn dev:all` | core, server, dashboard, plugin |

Each is `node scripts/dev.mjs <parts>`. Every package also has a `dev` script (`yarn workspace @vaultsync/dashboard dev`) that watches that package alone, for someone who wants their own arrangement of terminals.

The name is `dev`, not `serve`: nothing here is a separate server, and `dev` is what the other watch scripts in the ecosystem are called.

### D3. Starting and stopping

- Ctrl+C (or `SIGTERM`) stops every child, waits for them, and exits with status 0.
- If a child exits by itself (the server refusing its settings, say), its output has already been shown; the script stops the others and exits with that child's status. A crash of the *server process under `node --watch`* does not end the session: Node keeps waiting for the next change, which is the point of watch mode.
- Children are started without a shell, with `process.execPath` and resolved script paths, so there is nothing platform-specific in how they are launched.
- The server child runs in the repository root, so it reads the root `.env` exactly as `yarn server` does. When the server exits at once because the settings are unusable, its own message (from `add-env-configuration`) says why; the script adds one line pointing at `.env.example` when no `.env` exists.

### D4. Development builds of the plugin go into a vault only when one is configured

A new optional settings section, `development`, has one variable:

- `VAULTSYNC_DEV_VAULT`: the folder of an Obsidian vault used for development.

Unset, the section is off and `yarn dev:plugin` only rebuilds `packages/plugin/dist`. Set, after every successful rebuild the script copies `main.js` and `manifest.json` into `<vault>/.obsidian/plugins/vaultsync/`, and makes sure that folder contains an empty `.hotreload` file, which is the marker the community "Hot-Reload" plugin looks for to reload a plugin when its files change.

Safety, since this writes into someone's vault:

- The folder must exist and contain `.obsidian`; otherwise the command stops with a message and writes nothing. It never creates a vault.
- Only those three files are written. The plugin's `data.json` (which holds the sign-in token) and `sync-state.json` are never read, written or removed.
- The copy is of a finished build: a build that fails copies nothing, so a vault never receives a half-written bundle.

The section is declared in `packages/core/src/settings.ts`, so it appears, commented out, in `.env.example` and in `yarn env:check`. The plugin's esbuild configuration itself reads no settings: the root script reads them and passes the folder on, which keeps "the plugin build reads no environment variables" true for release builds.

### D5. Renaming the client's package

`packages/cli` becomes `packages/headless-client`, and `@vaultsync/cli` becomes `@vaultsync/headless-client`, moved with `git mv`. What follows from it: the root `client` script, the import of the client's entry in the tests, `.versionrc.json`, the Dockerfile's list of manifests, the usage text (which prints the path of the entry file), `yarn.lock`, and the documentation.

What does not change: the `yarn client` command, the `vaultsync` name in the package's `bin`, the options, the `client` settings section and its variables, and the `headless-client` spec's requirements.

The test file `cli.test.ts` is renamed `headless-client.test.ts` to match.

### D6. Order of work

1. Sync the spec deltas of `adopt-yarn-workspaces` and `add-env-configuration` into `openspec/specs/`, because this change modifies `repository-layout`, which exists only as a delta until then.
2. Rename the package, alone, with the suite passing before and after.
3. Add the watch modes and the script, then the settings section and the vault copy.
4. Tests, then documentation.

## Risks / Trade-offs

- [`tsc --watch` rewrites several files for one edit, so the server restarts more than once] → Node coalesces changes that arrive close together; a restart takes well under a second. Measured during implementation, and if it proves noisy the script holds the restart until the compiler prints that it is done.
- [`node --watch` only follows modules the server has imported, so a brand-new file is picked up only once something imports it] → That is also the moment it matters. Changing `.env` does not restart the server; the README says to press Ctrl+C and start again.
- [A development copy of the plugin overwrites a released plugin in the same vault] → Only a vault the developer names is touched, and the README says to use a vault kept for development.
- [The development tests start compilers and are slower than the rest of the suite] → They are few (start, restart, stop, copy), reuse one session where they can, and use generous time limits.
- [Leftover child processes if the script is killed outright (`SIGKILL`)] → Cannot be prevented from inside the script. Children exit by themselves when their parent's pipes close in most cases, and the README names the processes to look for.
- [Renaming the package breaks someone's local habit or an open branch] → `yarn client` is unchanged; the changelog entry names the old and new paths.

## Migration Plan

For a contributor: pull, run `yarn install` (the lockfile names the renamed package), and use `yarn dev`. Nothing to do for a deployed server or an installed plugin.

**Rollback:** revert the change and run `yarn install`.

## Open Questions

- None blocking.
