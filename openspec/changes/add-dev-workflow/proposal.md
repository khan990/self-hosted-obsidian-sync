## Why

There is no way to work on the code with a running system that follows your edits. The server has only a one-shot build (`yarn build:server`) followed by a start, so every change means stopping, rebuilding and starting again; the dashboard and the plugin are the same. NestJS's own watch mode (`nest start --watch`) is not available, because it comes from the `@nestjs/cli` package, which this repository does not install: the server is compiled with plain `tsc`, and it also depends on a second compiled package (`core`) that Nest's watcher knows nothing about.

Separately, the package for the headless client is called `cli`, while everything else (the spec, the documentation, the settings section) calls it the headless client.

## What Changes

- A `yarn dev` command that keeps a local system running while you edit: it rebuilds `core` and the server as their source changes, restarts the server when its compiled code changes, and rebuilds the dashboard bundle. One terminal, one Ctrl+C.
- `yarn dev:plugin`, which rebuilds the plugin bundle on every change and, when a development vault is configured, copies the build into that vault's plugin folder so Obsidian can reload it.
- `yarn dev:client`, which runs the headless client and restarts it when its code or `core` changes.
- `yarn dev:all` for all of the above except the client.
- Each package gets a `dev` script of its own, so one part can also be watched alone.
- An optional `development` section in `.env` with one variable, the path of an Obsidian vault to install development builds of the plugin into. Unset, nothing is copied anywhere. This is the first real use of optional settings sections.
- **BREAKING (paths, for contributors)** The package `packages/cli` (`@vaultsync/cli`) is renamed to `packages/headless-client` (`@vaultsync/headless-client`). The `yarn client` command, its options, its variables and its behaviour do not change.
- No new dependency. Watching uses what is already there: TypeScript's watch mode, esbuild's watch mode and Node's `--watch`.

Nothing about production changes: the same builds, the same image, the same commands to run a server.

## Capabilities

### New Capabilities
- `local-development`: the development commands, what each one watches and restarts, how they stop, and installing development builds of the plugin into a vault.

### Modified Capabilities
- `repository-layout`: the client's package is renamed, and the root commands gain the development commands.

## Impact

- **Root:** `scripts/dev.mjs` (new), the `dev`, `dev:plugin`, `dev:client` and `dev:all` scripts, `.env.example` (regenerated), `.versionrc.json` and the Dockerfile (the renamed path).
- **Packages:** a `dev` script in `core`, `server`, `dashboard`, `plugin` and the client; a `--watch` mode in the two esbuild configurations; `packages/cli` moved to `packages/headless-client` with its imports in `packages/e2e` updated.
- **Shared core:** a `developmentSection` in `packages/core/src/settings.ts`.
- **Tests:** new end-to-end tests for the development commands; the existing tests change only where they name the client's package.
- **Docs:** README (a "Developing" section), every package README, `ARCHITECTURE.md`, `AGENTS.md`, `openspec/config.yaml`, and the Purpose line of the `headless-client` spec.
- **Other open changes:** `adopt-yarn-workspaces` and `add-env-configuration` are complete but not archived, and this change modifies requirements they introduce, so their spec deltas are synced into `openspec/specs/` first. Paths naming `packages/cli` in the designs and task lists of the other open changes are updated.
- **Compatibility:** none affected. The wire protocol, the data directory, the released plugin and the Docker image's behaviour are untouched.
