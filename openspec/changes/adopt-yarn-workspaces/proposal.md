## Why

All five parts of VaultSync (shared core, server, dashboard, Obsidian plugin, headless client) live in one npm package, so they share one dependency list, one set of scripts and one TypeScript setup. The server's production install carries nothing it should not only because every front-end dependency was put under `devDependencies` by convention, each part reaches into the others with relative paths such as `../../core/protocol.ts`, and nothing states which part may depend on which. Two more parts are already planned (the web editor and hosted workspaces), and each would add to the same pile.

## What Changes

- The repository becomes a Yarn workspaces monorepo. Each part is its own package under `packages/` with its own `package.json`, dependencies, TypeScript configuration and scripts.
- **BREAKING (for contributors and deployers, not for users)** Yarn replaces npm. `package-lock.json` is replaced by `yarn.lock`, and every `npm run <script>` becomes `yarn <script>`. The root keeps the script names used today (`build:server`, `build:plugin`, `build:dashboard`, `server`, `start`, `client`, `test`, `typecheck`, `release`).
- **BREAKING (paths)** Build outputs move into their packages: the plugin is built to `packages/plugin/dist/`, the dashboard to `packages/dashboard/dist/`, the server to `packages/server/dist/`. The release instructions and the Dockerfile follow.
- Packages refer to each other by name (`@vaultsync/core/protocol`) instead of by relative path, and declare those dependencies in their `package.json`.
- The shared core gets a build step (TypeScript to JavaScript plus type declarations). The other packages consume its built output.
- The end-to-end tests move into their own package, which depends on the packages it tests.
- No behaviour changes: the wire protocol, the data directory, the HTTP API, the plugin's behaviour and the built plugin's file names (`main.js`, `manifest.json`) stay exactly as they are. A released plugin and an existing server keep working with each other.

## Capabilities

### New Capabilities
- `repository-layout`: the workspace packages, what each may depend on, the pinned package manager, the root commands, and the build order.

### Modified Capabilities
- `plugin-distribution`: the build command and output location, which files carry the version, and the release command.
- `admin-dashboard`: the dashboard's build command, source location and output location.

## Impact

- **Layout:** `src/core`, `src/server`, `src/dashboard`, `src/plugin`, `src/cli` and `test/` move to `packages/{core,server,dashboard,plugin,cli,e2e}`. File history is kept with `git mv`.
- **Root files:** `package.json` (workspaces and scripts only), `yarn.lock`, `.yarnrc.yml`, the pinned Yarn release under `.yarn/releases/`, `tsconfig.base.json`, `.versionrc.json`, `.gitignore`, `Dockerfile`. `package-lock.json`, `esbuild.config.mjs`, `tsconfig.server.json` and `tsconfig.dashboard.json` are removed or split into the packages.
- **Code:** import specifiers that cross a package boundary; how the server finds the dashboard's files; how the tests find the server and the client. No logic changes.
- **Docs:** README, `ARCHITECTURE.md`, `AGENTS.md`, `openspec/config.yaml` (paths and commands), and the Purpose lines of the specs that name `src/` paths.
- **Other open changes:** `add-user-accounts` must have its specs synced into `openspec/specs/` before this change is archived, because this change modifies a requirement it introduces. `add-web-editor` and `add-hosted-workspaces` name `src/` paths and `npm run` commands in their designs and tasks and need those updated once this lands.
- **Deployments:** anyone building the Docker image or running from a checkout must switch to the new commands. The image's behaviour, port, volume and environment variables are unchanged.
