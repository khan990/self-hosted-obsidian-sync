## 1. Prerequisites

- [ ] 1.1 Sync the spec deltas of `adopt-yarn-workspaces` and `add-env-configuration` into `openspec/specs/` (both changes are complete; they stay unarchived), so that `repository-layout` and `environment-configuration` exist as main specs
- [ ] 1.2 Record the baseline: number of passing tests and the size of the plugin bundle

## 2. Rename the client's package

- [ ] 2.1 `git mv packages/cli packages/headless-client`; rename the package to `@vaultsync/headless-client`; update the root `client` script, `packages/e2e/package.json`, the import of the client's entry in the tests, `.versionrc.json`, the Dockerfile and the path in the client's usage text; run `yarn install`
- [ ] 2.2 Rename `packages/e2e/test/cli.test.ts` to `headless-client.test.ts`
- [ ] 2.3 Confirm the whole suite passes, that `yarn client` behaves as before, and that `@vaultsync/cli` and `packages/cli` appear nowhere outside the changelog, archived plans and the completed changes' own artifacts

## 3. Watch modes in the packages

- [ ] 3.1 Add `dev` scripts to `core` and `server` (`tsc --watch --preserveWatchOutput`) and a `dev:run` script to `server` (`node --watch dist/main.js`)
- [ ] 3.2 Add a `--watch` mode to the dashboard's `esbuild.config.mjs` (esbuild's `context().watch()`, writing `index.html` after every build) and a `dev` script
- [ ] 3.3 Add a `--watch` mode to the plugin's `esbuild.config.mjs` with an optional folder to copy each successful build into, and a `dev` script; a plain build stays byte-identical to before
- [ ] 3.4 Add a `dev` script to the client (`node --watch src/main.ts`)

## 4. The development command

- [ ] 4.1 Add `scripts/dev.mjs`: parse the parts to run, do the initial build, start the children without a shell, prefix every line with its part
- [ ] 4.2 Implement stopping: Ctrl+C and `SIGTERM` stop every child and exit 0; a child that ends by itself stops the others and its status becomes the command's; a server crash under `node --watch` does not end the command
- [ ] 4.3 Add the hint naming `.env.example` when the server ends at once and no `.env` exists
- [ ] 4.4 Add the root scripts `dev`, `dev:plugin`, `dev:client` and `dev:all`

## 5. Development vault

- [ ] 5.1 Declare the optional `development` section with `VAULTSYNC_DEV_VAULT` in `packages/core/src/settings.ts` and regenerate `.env.example`
- [ ] 5.2 In `scripts/dev.mjs`, read that section for the plugin part, refuse a folder that does not exist or has no `.obsidian`, and pass the plugin folder to the plugin's watch build
- [ ] 5.3 Implement the copy after each successful build: `main.js`, `manifest.json` and an empty `.hotreload`, written so that a failed build changes nothing and nothing else in the folder is touched

## 6. Tests

- [ ] 6.1 `packages/e2e/test/dev.test.ts`, server: `dev` started with a temporary data directory and a free port brings up a listening server that serves `/admin/`; a change to a compiled server file restarts it; Ctrl+C frees the port and leaves no child running; unusable settings end the command with a non-zero status and the `.env.example` hint
- [ ] 6.2 Plugin: with no vault nothing outside the repository is written; with a temporary vault the three files appear and `manifest.json` matches; pre-existing `data.json` and `sync-state.json` are unchanged; a folder without `.obsidian` is refused and left empty
- [ ] 6.3 Client: `dev:client` passes its arguments through and syncs a folder against a harness server
- [ ] 6.4 Confirm `yarn build:plugin` output is byte-identical with and without `VAULTSYNC_DEV_VAULT`, and that `.env.example` still matches the declarations
- [ ] 6.5 By hand: run `yarn dev`, edit a server file, a core file and a dashboard file, and confirm each scenario; introduce a compile error and fix it; note how many restarts one edit causes

## 7. Docs

- [ ] 7.1 README: a "Developing" section (the four commands, what each watches, the development vault and the Hot-Reload plugin, that `.env` changes need a restart) and the renamed package in the package table; a short note on why NestJS's own watch command is not used
- [ ] 7.2 Update every package README (a "Developing" paragraph each, the renamed client), `ARCHITECTURE.md`, `AGENTS.md` and `openspec/config.yaml`
- [ ] 7.3 Update the Purpose line of the `headless-client` main spec and the `packages/cli` paths in the designs and task lists of the other open changes, without changing their requirements
- [ ] 7.4 Run `yarn typecheck`, `yarn test` and `openspec validate --all --strict`
