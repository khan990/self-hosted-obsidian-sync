## Context

Today there is one `package.json` at the root. Its `dependencies` are the server's (NestJS, `ws`, `node-diff3`); everything the dashboard and plugin need (React, MUI, `obsidian`, esbuild) is under `devDependencies` because it is bundled. The parts are folders under `src/`:

| Folder | Runs as | Imports from |
|---|---|---|
| `src/core` | TypeScript source, never built on its own | nothing |
| `src/server` | compiled by `tsc -p tsconfig.server.json` into `dist/` (decorators) | `core` by relative path, which `tsc` compiles into `dist/core` |
| `src/dashboard` | bundled by `esbuild.config.mjs dashboard` into `dist/dashboard` | nothing |
| `src/plugin` | bundled by `esbuild.config.mjs` into `dist/plugin` | `core` by relative path |
| `src/cli` | run from source with Node's type stripping | `core` by relative path |
| `test/` | run from source; imports the compiled server from `../dist/server/server.js` | `core`, `plugin`, `cli`, compiled server |

The server finds the dashboard at `dist/dashboard` beside its own compiled files. Node is 26. Yarn 1.22 is installed on the owner's machine; Node 25 and later no longer ship Corepack.

Constraints: the wire protocol and the data directory must not change; data safety rules are untouched because no logic moves; the plugin release must still consist of `main.js` and `manifest.json`.

## Goals / Non-Goals

**Goals:**

- One package per part, each stating its own dependencies and its dependencies on other parts.
- One command from the root to install, build, typecheck and test everything.
- The server's production install contains only what the server needs at run time.
- A layout that the planned web editor and hosted workspaces can be added to as further packages.
- No change in behaviour, verified by the existing 66 end-to-end tests passing unchanged in what they assert.

**Non-Goals:**

- Publishing any package to the npm registry. All packages stay `private`.
- Independent version numbers per package. The whole repository keeps one version.
- Changing bundlers, the test runner, or any dependency version beyond what the move forces.
- Splitting the server's NestJS modules into packages.
- Continuous integration; the repository has none today.

## Decisions

### D1. Six packages under `packages/`

| Directory | Name | Depends on (workspace) |
|---|---|---|
| `packages/core` | `@vaultsync/core` | none |
| `packages/server` | `@vaultsync/server` | `core`, `dashboard` |
| `packages/dashboard` | `@vaultsync/dashboard` | none |
| `packages/plugin` | `@vaultsync/obsidian-plugin` | `core` |
| `packages/cli` | `@vaultsync/cli` | `core` |
| `packages/e2e` | `@vaultsync/e2e` | `core`, `server`, `plugin`, `cli` |

Every package is `private` and has `"type": "module"`. The root `package.json` is `private`, lists `"workspaces": ["packages/*"]`, and holds only scripts and the tools used from the root (`standard-version`, `typescript`).

*Alternative considered:* `apps/` for server, dashboard, plugin and cli and `packages/` for core. Rejected as more structure than six packages need.

### D2. Yarn 4 with the `node_modules` linker, pinned in the repository

`yarn set version stable --yarn-path` commits the Yarn release to `.yarn/releases/` and points `.yarnrc.yml` at it, with `nodeLinker: node-modules`. Any installed `yarn` (including the 1.22 already on the owner's machine) then runs the pinned release, and the Docker image needs no Corepack, which Node 26 images do not include. `packageManager` in the root `package.json` records the same version.

The `node_modules` linker is chosen over Plug'n'Play because esbuild, NestJS's reflection and Node's own type stripping all work with it without extra configuration, and type stripping refuses files that resolve inside `node_modules` but follows workspace symlinks to their real location.

*Alternatives considered:* Yarn 1 (classic), which is what is installed. Rejected because it is in maintenance only and lacks `workspaces focus`, which D7 uses for the production image. npm workspaces. Rejected because the owner asked for Yarn.

### D3. Packages import each other by name through `exports`

`@vaultsync/core` exports its modules as subpaths (`@vaultsync/core/protocol`, `/engine`, `/api`, `/merge`, `/hash`, `/nodefs`). There is no barrel file: the plugin must not pull `nodefs` (Node's `fs`) into its bundle, and subpaths make that structural.

Each package's `exports` map is the whole of its public surface: `@vaultsync/server` exports its embedding entry (`createSyncServer`, `createApp`, their types); `@vaultsync/obsidian-plugin` exports the modules that do not import `obsidian` (`settings`, `text`, `activity`), which the tests use; `@vaultsync/cli` exports its entry file so the tests can spawn it; `@vaultsync/dashboard` exports only `./package.json`, which is how the server locates it (D6).

### D4. The core is built; plugin and client still run or bundle from source

`@vaultsync/core` gets a `build` script: `tsc` emits JavaScript and declarations to `packages/core/dist`, and its `exports` point there. This is needed because the server is compiled by `tsc` with its own `rootDir`: a package that resolved to TypeScript source outside that root would be pulled into the server's compilation and rejected.

The plugin (bundled by esbuild) and the client (run by Node directly) keep running from their own TypeScript source, so the erasable-syntax rule stays for `core`, `plugin` and `cli`. The server stays the only package that uses decorators.

Consequence: `core` must be built before anything that imports it runs. `yarn build` builds in dependency order, and the root `test`, `typecheck`, `server` and `client` scripts build what they need first, as `pretest` does today.

*Alternatives considered:* exporting core's `.ts` source and letting every consumer strip types. Rejected for the server reason above. A `source` export condition for development alongside the built one. Rejected as two ways to resolve the same import, which makes "works in tests, fails in production" possible.

### D5. One TypeScript base, one configuration per package

`tsconfig.base.json` at the root holds the shared options (strict, ES2022, `verbatimModuleSyntax`, `allowImportingTsExtensions`, `erasableSyntaxOnly`). Each package extends it: `core` adds emit and declarations; `server` switches to NodeNext, emit and decorators and turns `erasableSyntaxOnly` off; `dashboard` adds JSX and DOM; `plugin`, `cli` and `e2e` typecheck only. Each package has a `typecheck` script, and the root runs them all.

The single `esbuild.config.mjs` is split into `packages/plugin/esbuild.config.mjs` and `packages/dashboard/esbuild.config.mjs`, each unchanged in its options apart from paths.

### D6. Build outputs live in their package; the server finds the dashboard by resolving its package

- Plugin: `packages/plugin/dist/main.js` and `manifest.json` (was `dist/plugin/`).
- Dashboard: `packages/dashboard/dist/index.html` and `assets/` (was `dist/dashboard/`).
- Server: `packages/server/dist/` (was `dist/server/`, with core compiled alongside in `dist/core/`).
- Core: `packages/core/dist/`.

The server's default dashboard folder becomes the `dist` folder of the resolved `@vaultsync/dashboard` package, found with `import.meta.resolve('@vaultsync/dashboard/package.json')`. The `dashboardDir` option still overrides it, and a missing folder still means `/admin` answers 404 while everything else works.

### D7. Docker image

The build stage copies the manifests and the pinned Yarn release, runs `yarn install --immutable`, copies the `core`, `server` and `dashboard` packages, and builds them. The runtime stage copies the manifests, runs `yarn workspaces focus @vaultsync/server --production` (which installs the server's run-time dependencies and links `core` and `dashboard`), copies the three `dist` folders from the build stage, and starts `packages/server/dist/main.js`. Port, volume, user and environment variables are unchanged.

### D8. One version, bumped in every manifest

`standard-version` stays. `.versionrc.json` lists the root `package.json`, each `packages/*/package.json` and `packages/plugin/manifest.json` as bump files; `yarn.lock` holds no version for workspace packages, so it is not one of them. The tag format (bare version, no `v`) and the changelog are unchanged.

### D9. Tests move as one package

All of `test/` moves to `packages/e2e/` unchanged except for import specifiers: `@vaultsync/core/...`, `@vaultsync/server`, `@vaultsync/obsidian-plugin/...`, and the client's entry file resolved through `@vaultsync/cli`. The tests of the plugin's pure modules stay with the others, because two of them need the shared server harness.

### D10. The move is done in a few commits that each build and pass

1. Sync `add-user-accounts` specs into `openspec/specs/` (prerequisite, no code).
2. Introduce Yarn and the workspace root while the code is still in `src/` (lockfile swap only), and confirm the suite passes.
3. Move one package at a time with `git mv`, fixing imports and scripts, in dependency order: core, server, dashboard, plugin, cli, e2e. The suite passes after each.
4. Dockerfile, docs, release configuration.

Keeping moves and edits in the same commit per package costs some of Git's rename detection, so each move commit changes only import specifiers and configuration, nothing else.

## Risks / Trade-offs

- [Yarn resolves different dependency versions than `package-lock.json` pinned] → Generate `yarn.lock` from the existing `node_modules` tree's versions where possible (`yarn import` is Yarn 1 only, so instead: install, then compare `yarn why` for the direct dependencies against `package-lock.json` and pin any that drifted). The 66 tests and a dashboard smoke check run on the new lockfile before any file moves.
- [A forgotten build of `core` makes consumers fail with a missing-module error] → Root scripts build dependencies first; the README says `yarn build` once after cloning.
- [The plugin bundle changes because it now bundles compiled core JavaScript instead of TypeScript source] → Behaviour is the same code after type erasure. Compare bundle size before and after, load the bundle against a stubbed `obsidian` module as before, and keep manual check 8.9 of `add-user-accounts` (running the plugin in Obsidian) as the gate it already is.
- [Node refuses to strip types for a workspace file reached through `node_modules`] → Node resolves symlinks to real paths by default, so workspace files are outside `node_modules`. Verified early in step 3 by running the client and one test through the package name; if it fails, the e2e package imports those files by relative path instead.
- [The Docker image cannot be built on the owner's machine while the Docker daemon is stopped] → The Dockerfile task is only ticked after an actual build and a request to `/admin` in the container. Until then it stays open, as task 9.1 of `add-user-accounts` does.
- [Two open changes (`add-web-editor`, `add-hosted-workspaces`) describe work in terms of `src/` paths] → A task updates their designs and task lists to the new paths and commands. Their requirements are not touched.
- [Contributors with muscle memory for `npm run`] → The root script names are kept, so the only change is the word `yarn`. Running `npm install` by mistake is caught by `"packageManager"` and a note in the README.

## Migration Plan

For someone running from a checkout:

1. Pull, delete the old `node_modules` and `dist` folders.
2. `yarn install`, then `yarn build`.
3. Start as before with `yarn server` (or `yarn start`), with the same environment variables and the same data directory.

For someone using Docker: rebuild the image; run it exactly as before.

For plugin users: nothing. The release assets are the same two files.

**Rollback:** revert the merge commit. The data directory is not involved, so there is nothing to migrate back.

## Open Questions

- None blocking. Whether the planned web editor becomes `packages/editor` or part of `packages/dashboard` is for that change to decide.
