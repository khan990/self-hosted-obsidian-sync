# repository-layout Specification

## Purpose

How the repository is organised: a Yarn workspaces monorepo with one private package per part, which package may depend on which, the pinned package manager, the commands offered at the root, and the order in which packages are built.

## Requirements

### Requirement: One package per part
The repository SHALL be a Yarn workspaces monorepo in which each part is a private package under `packages/`: `@vaultsync/core` (shared sync logic and protocol), `@vaultsync/server`, `@vaultsync/dashboard`, `@vaultsync/obsidian-plugin`, `@vaultsync/headless-client` and `@vaultsync/e2e` (the end-to-end tests). The root package SHALL hold no application code.

#### Scenario: Listing the workspaces
- **WHEN** `yarn workspaces list` is run at the root
- **THEN** it lists the root and exactly those six packages

#### Scenario: Nothing is publishable
- **WHEN** the `package.json` of the root and of every package is read
- **THEN** each has `"private": true`

### Requirement: Declared dependencies between packages
A package SHALL use another package only through that package's name and its `exports`, and only when it lists it in its own `package.json`. `@vaultsync/core` SHALL depend on no other workspace package, and no package other than `@vaultsync/e2e` SHALL depend on `@vaultsync/server`, `@vaultsync/obsidian-plugin` or `@vaultsync/headless-client`.

#### Scenario: No path reaches into another package
- **WHEN** the source of every package is searched for import specifiers
- **THEN** none is a relative path that leaves its own package

#### Scenario: Core stands alone
- **WHEN** `packages/core/package.json` is read
- **THEN** it lists no `@vaultsync/*` dependency

### Requirement: Each package owns its dependencies
Every third-party dependency SHALL be listed by the package that imports it, so that installing the server for production installs the server's run-time dependencies and those of the workspace packages it depends on, and nothing else.

#### Scenario: Production install of the server
- **WHEN** `yarn workspaces focus @vaultsync/server --production` is run on a clean checkout
- **THEN** `node_modules` contains NestJS and `ws`, and contains neither React, MUI, `obsidian` nor esbuild

### Requirement: Pinned package manager
The repository SHALL pin its Yarn release in version control and record it in `packageManager`, so that the same Yarn version is used on every machine and in the Docker build without Corepack. The lockfile SHALL be `yarn.lock`, and the repository SHALL NOT contain a `package-lock.json`.

#### Scenario: Machine with an older Yarn
- **WHEN** `yarn --version` is run at the root on a machine whose global Yarn is 1.22
- **THEN** it prints the pinned version

#### Scenario: Reproducible install
- **WHEN** `yarn install --immutable` is run on a clean checkout
- **THEN** it succeeds without changing `yarn.lock`

### Requirement: Root commands
The root SHALL offer these commands, each working from a clean checkout after `yarn install`: `yarn build` (every package, in dependency order), `yarn build:server`, `yarn build:plugin`, `yarn build:dashboard`, `yarn server` (build what the server needs, then start it), `yarn start` (start an already built server), `yarn client` (the headless client, passing its arguments through), `yarn typecheck` (every package), `yarn test` (the end-to-end tests) and `yarn release`.

#### Scenario: Fresh clone to green tests
- **WHEN** `yarn install` and then `yarn test` are run on a fresh clone
- **THEN** whatever the tests need is built first and the whole suite passes

#### Scenario: Client arguments pass through
- **WHEN** `yarn client login --url <url> --user mira --dir <folder>` is run
- **THEN** the headless client receives exactly those arguments

#### Scenario: Typecheck covers every package
- **WHEN** a type error is introduced in any one package and `yarn typecheck` is run
- **THEN** it fails and names that package's file

### Requirement: Build order
A package that another package imports at build or run time SHALL be built before it. `yarn build` SHALL build `@vaultsync/core` before the packages that depend on it.

#### Scenario: Clean build
- **WHEN** every `dist` folder is deleted and `yarn build` is run
- **THEN** it succeeds, and each of `core`, `server`, `dashboard` and `plugin` has its `dist` folder

### Requirement: Behaviour is unchanged by the layout
Restructuring the repository SHALL NOT change the wire protocol, the data directory, the HTTP API, the plugin's or the client's behaviour, or the names of the plugin's release files.

#### Scenario: The suite passes unchanged
- **WHEN** the end-to-end tests from before the restructuring are run after it, with only their import specifiers changed
- **THEN** all of them pass

#### Scenario: Existing data directory
- **WHEN** the restructured server is started on a data directory written before the restructuring
- **THEN** devices sync with it without re-uploading or re-downloading anything
