## MODIFIED Requirements

### Requirement: One package per part
The repository SHALL be a Yarn workspaces monorepo in which each part is a private package under `packages/`: `@vaultsync/core` (shared sync logic and protocol), `@vaultsync/server`, `@vaultsync/dashboard`, `@vaultsync/obsidian-plugin`, `@vaultsync/headless-client` (in `packages/headless-client`) and `@vaultsync/e2e` (the end-to-end tests). The root package SHALL hold no application code.

#### Scenario: Listing the workspaces
- **WHEN** `yarn workspaces list` is run at the root
- **THEN** it lists the root and exactly those six packages

#### Scenario: Nothing is publishable
- **WHEN** the `package.json` of the root and of every package is read
- **THEN** each has `"private": true`

#### Scenario: The old name is gone
- **WHEN** the repository is searched for `@vaultsync/cli` and for the folder `packages/cli`
- **THEN** neither is found outside the changelog and archived plans

### Requirement: Declared dependencies between packages
A package SHALL use another package only through that package's name and its `exports`, and only when it lists it in its own `package.json`. `@vaultsync/core` SHALL depend on no other workspace package, and no package other than `@vaultsync/e2e` SHALL depend on `@vaultsync/server`, `@vaultsync/obsidian-plugin` or `@vaultsync/headless-client`.

#### Scenario: No path reaches into another package
- **WHEN** the source of every package is searched for import specifiers
- **THEN** none is a relative path that leaves its own package

#### Scenario: Core stands alone
- **WHEN** `packages/core/package.json` is read
- **THEN** it lists no `@vaultsync/*` dependency

### Requirement: Root commands
The root SHALL offer these commands, each working from a clean checkout after `yarn install`: `yarn build` (every package, in dependency order), `yarn build:server`, `yarn build:plugin`, `yarn build:dashboard`, `yarn server` (build what the server needs, then start it), `yarn start` (start an already built server), `yarn client` (the headless client, passing its arguments through), `yarn typecheck` (every package), `yarn test` (the end-to-end tests), `yarn release`, and the development commands `yarn dev`, `yarn dev:plugin`, `yarn dev:client` and `yarn dev:all`.

#### Scenario: Fresh clone to green tests
- **WHEN** `yarn install` and then `yarn test` are run on a fresh clone
- **THEN** whatever the tests need is built first and the whole suite passes

#### Scenario: Client arguments pass through
- **WHEN** `yarn client login --url <url> --user mira --dir <folder>` is run
- **THEN** the headless client receives exactly those arguments

#### Scenario: Typecheck covers every package
- **WHEN** a type error is introduced in any one package and `yarn typecheck` is run
- **THEN** it fails and names that package's file

#### Scenario: The client command is unaffected by the rename
- **WHEN** `yarn client` is run with the options and variables it took before its package was renamed
- **THEN** it behaves as before
