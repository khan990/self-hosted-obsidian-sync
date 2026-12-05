Every group ends with the whole suite passing. Nothing in groups 2 to 8 changes logic: only locations, import specifiers, scripts and configuration.

## 1. Prerequisites

- [ ] 1.1 Sync the `add-user-accounts` spec deltas into `openspec/specs/` (the change itself stays open for its two manual checks), so that `admin-dashboard` and the updated `server-runtime` exist as main specs
- [ ] 1.2 Record the baseline on `main`: number of passing tests, size of `dist/plugin/main.js`, and the list of files in `dist/dashboard`

## 2. Yarn at the root

- [ ] 2.1 Pin Yarn 4 with `yarn set version stable --yarn-path`; set `nodeLinker: node-modules` in `.yarnrc.yml`; add `packageManager` to `package.json`; update `.gitignore` for Yarn's cache and state files while keeping `.yarn/releases`
- [ ] 2.2 Run `yarn install`, delete `package-lock.json`, and compare the resolved version of every direct dependency with what `package-lock.json` had; pin any that drifted
- [ ] 2.3 With the code still in `src/`, run typecheck, the three builds and the tests through Yarn and confirm they match the baseline

## 3. Workspace root and core

- [ ] 3.1 Turn the root `package.json` into the workspace root (`workspaces: ["packages/*"]`, private) and add `tsconfig.base.json` with the shared compiler options
- [ ] 3.2 `git mv src/core packages/core/src`; add its `package.json` (`@vaultsync/core`, `node-diff3`, subpath `exports` to `dist`), its `tsconfig.json` and a `build` script that emits JavaScript and declarations
- [ ] 3.3 Point the remaining `src/` parts and the tests at `@vaultsync/core/...` and confirm the suite passes

## 4. Server and dashboard

- [ ] 4.1 `git mv src/dashboard packages/dashboard/src`; add its `package.json` (React, MUI, TanStack Query, fonts, esbuild as dev dependencies; exports `./package.json`), `tsconfig.json`, and its own `esbuild.config.mjs` building to `packages/dashboard/dist`
- [ ] 4.2 `git mv src/server packages/server/src`; add its `package.json` (NestJS, `ws`, `rxjs`, `reflect-metadata`; depends on `core` and `dashboard`; exports the embedding entry), and its `tsconfig.json` (NodeNext, decorators, emit to `packages/server/dist`)
- [ ] 4.3 Make the server's default dashboard folder the `dist` of the resolved `@vaultsync/dashboard` package, keeping the `dashboardDir` option and the 404 when the folder is missing
- [ ] 4.4 Confirm the suite passes, then start the built server and check `/admin/` serves the dashboard with its assets and Content-Security-Policy header, and answers 404 when `packages/dashboard/dist` is absent

## 5. Plugin and client

- [ ] 5.1 `git mv src/plugin packages/plugin/src` with `manifest.json` at `packages/plugin/manifest.json`; add its `package.json` (`obsidian`, esbuild; depends on `core`; exports `settings`, `text`, `activity`), `tsconfig.json`, and its own `esbuild.config.mjs` building to `packages/plugin/dist`
- [ ] 5.2 Build the plugin; compare the bundle size with the baseline, confirm it has no import other than the ones Obsidian provides and no `@vaultsync/` specifier, and load it against a stubbed `obsidian` module
- [ ] 5.3 `git mv src/cli packages/cli/src`; add its `package.json` (depends on `core`; `bin`; exports its entry) and `tsconfig.json`; confirm `yarn client` runs from source and passes its arguments through

## 6. Tests

- [ ] 6.1 `git mv test packages/e2e/test`; add its `package.json` (depends on `core`, `server`, `plugin`, `cli`), `tsconfig.json` and `test` script; change import specifiers to package names and resolve the client's entry file through `@vaultsync/cli`
- [ ] 6.2 Confirm all tests pass with only import specifiers and paths changed in the test files, and that no source file in any package imports across a package boundary by relative path

## 7. Root commands and cleanup

- [ ] 7.1 Add the root scripts `build`, `build:server`, `build:plugin`, `build:dashboard`, `server`, `start`, `client`, `typecheck`, `test`, `release`, building dependencies first where needed
- [ ] 7.2 Remove the root `esbuild.config.mjs`, `tsconfig.server.json`, `tsconfig.dashboard.json` and the emptied `src/` and `test/`; reduce the root `tsconfig.json` to what editors need
- [ ] 7.3 From a fresh clone in a scratch folder: `yarn install --immutable`, `yarn build`, `yarn typecheck`, `yarn test`; then `yarn workspaces focus @vaultsync/server --production` and confirm React, MUI, `obsidian` and esbuild are absent from `node_modules` and the server still starts

## 8. Release, Docker and docs

- [ ] 8.1 Update `.versionrc.json` to bump the root, every package manifest and `packages/plugin/manifest.json`; set every package to the current version; check with `yarn release --dry-run`
- [ ] 8.2 Rewrite the Dockerfile for the workspace (build stage builds `core`, `server` and `dashboard`; runtime stage uses `workspaces focus --production`), build the image and confirm sync and `/admin` work from the container
- [ ] 8.3 Update README (install, commands, release steps with the new asset paths, the package table), `ARCHITECTURE.md` (paths), `AGENTS.md` and `openspec/config.yaml` (paths, and that `core` is now built)
- [ ] 8.4 Update the Purpose lines of the main specs that name `src/` paths, and the `src/` paths and `npm run` commands in the designs and task lists of `add-web-editor` and `add-hosted-workspaces`, without touching their requirements
