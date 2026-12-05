## ADDED Requirements

### Requirement: A running system that follows edits
`yarn dev` SHALL build what the server needs, start the server, and from then on: recompile `@vaultsync/core` and the server when their source changes, restart the server when its compiled code or the compiled core code it uses changes, and rebuild the dashboard bundle when the dashboard's source changes. It SHALL work from a clean checkout after `yarn install`, given usable settings.

#### Scenario: Fresh checkout
- **WHEN** `yarn dev` is run on a fresh checkout with a `.env` that sets the administrator password
- **THEN** the server is listening and `/admin/` serves the dashboard, without any other command having been run

#### Scenario: Edit in the server
- **WHEN** a source file of the server is changed while `yarn dev` is running
- **THEN** the server is recompiled and restarted, and answers requests with the new code, without anything being typed

#### Scenario: Edit in core
- **WHEN** a source file of `@vaultsync/core` that the server uses is changed while `yarn dev` is running
- **THEN** core is recompiled and the server is restarted

#### Scenario: Edit in the dashboard
- **WHEN** a source file of the dashboard is changed while `yarn dev` is running
- **THEN** the bundle is rebuilt, the server is not restarted, and reloading `/admin/` shows the change

#### Scenario: A compile error
- **WHEN** a change does not compile
- **THEN** the error is shown, the command keeps running, and the next successful compile brings the system up to date

### Requirement: The same builds as a release
The development commands SHALL compile and bundle with the same configurations as the release builds, and SHALL add no dependency that a release build does not already use.

#### Scenario: Output is interchangeable
- **WHEN** `yarn dev` has been running and is stopped
- **THEN** `yarn start` starts the server from the output it left behind

### Requirement: Settings in development
The server started by `yarn dev` SHALL read its settings exactly as `yarn server` does. When it cannot start because of its settings, the command SHALL show the server's message and end with a non-zero status, and when no `.env` exists it SHALL also point to `.env.example`.

#### Scenario: No settings file on a first run
- **WHEN** `yarn dev` is run on a checkout with no `.env`, no data directory and no administrator password in the environment
- **THEN** the output says that the server needs an administrator password, names `.env.example`, and the command ends with a non-zero status

### Requirement: Stopping
Interrupting a development command SHALL stop every process it started and SHALL leave none running. When one of its long-running processes ends by itself, the command SHALL stop the others and end with that process's status. A crash of the server under watch SHALL NOT end the command.

#### Scenario: Ctrl+C
- **WHEN** `yarn dev` is interrupted
- **THEN** the server's port is free again within a few seconds and no compiler is left running

#### Scenario: The server crashes on a request
- **WHEN** the watched server process exits because of an error while `yarn dev` is running
- **THEN** the command keeps running and the server starts again on the next change

### Requirement: Output says which part is speaking
Every line a development command shows SHALL be prefixed with the part it came from.

#### Scenario: Two parts print at once
- **WHEN** the server and the dashboard build both print
- **THEN** each line starts with `[server]` or `[dashboard]`

### Requirement: Plugin development
`yarn dev:plugin` SHALL rebuild the plugin bundle whenever the plugin's or core's source changes. When a development vault is configured, it SHALL after every successful rebuild copy `main.js` and `manifest.json` into `<vault>/.obsidian/plugins/vaultsync/` and ensure that folder contains a `.hotreload` file. It SHALL write nothing else into the vault, and SHALL NOT read, change or remove the plugin's `data.json` or `sync-state.json`.

#### Scenario: No vault configured
- **WHEN** `yarn dev:plugin` is run without a development vault
- **THEN** the bundle in `packages/plugin/dist` is kept up to date and nothing is written anywhere else

#### Scenario: Vault configured
- **WHEN** a development vault is configured and a plugin source file is changed
- **THEN** that vault's plugin folder holds the new `main.js`, a `manifest.json` identical to the package's, and a `.hotreload` file

#### Scenario: Existing plugin data in the vault
- **WHEN** the vault's plugin folder already holds `data.json` and `sync-state.json`
- **THEN** both are byte-for-byte unchanged after any number of rebuilds

#### Scenario: A build that fails
- **WHEN** a change to the plugin does not compile
- **THEN** the files in the vault stay as the last successful build left them

### Requirement: The development vault is optional and checked
The development vault SHALL be configured with `VAULTSYNC_DEV_VAULT`, the one variable of an optional settings section. While it is unset, no development command SHALL write outside the repository. When it is set to a folder that does not exist or does not contain `.obsidian`, `yarn dev:plugin` SHALL end with a message and write nothing; it SHALL NOT create a vault.

#### Scenario: Not an Obsidian vault
- **WHEN** `VAULTSYNC_DEV_VAULT` names a folder without `.obsidian`
- **THEN** the command says that the folder is not an Obsidian vault, creates nothing in it, and ends with a non-zero status

#### Scenario: Listed with the other settings
- **WHEN** `.env.example` is read
- **THEN** it documents `VAULTSYNC_DEV_VAULT` under an optional section, commented out

### Requirement: Client development
`yarn dev:client` SHALL run the headless client with the arguments it is given and restart it when the client's source or the compiled core code it uses changes.

#### Scenario: Arguments pass through
- **WHEN** `yarn dev:client --url <url> --vault notes --dir <folder>` is run
- **THEN** the client starts syncing that folder, and is restarted with the same arguments when its source changes

### Requirement: Everything at once, and each part alone
`yarn dev:all` SHALL run the server, the dashboard and the plugin together. Every package that has something to watch SHALL also have a `dev` script that watches that package alone.

#### Scenario: One package alone
- **WHEN** `yarn workspace @vaultsync/dashboard dev` is run
- **THEN** only the dashboard bundle is rebuilt on change

### Requirement: Release builds are unaffected
The release builds SHALL produce the same output whether or not a development vault is configured, and the plugin's build SHALL NOT read settings itself.

#### Scenario: Building with a development vault configured
- **WHEN** `yarn build:plugin` is run with and without `VAULTSYNC_DEV_VAULT` set
- **THEN** the two bundles are identical and nothing is written to the vault
