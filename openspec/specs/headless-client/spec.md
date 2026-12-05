# headless-client Specification

## Purpose

A command-line client (`src/cli/main.ts`) that keeps a plain folder in sync with a vault using the same engine as the plugin, without Obsidian. It is meant for a server-side mirror, for backups, and it is what the end-to-end tests use as simulated devices.

## Requirements

### Requirement: Command-line options
The client SHALL take `--url`, `--vault` and `--dir`, an optional `--device` (default: the machine's host name), and the token from `--token` or the `VAULTSYNC_TOKEN` environment variable. When a required value is missing it SHALL print its usage and exit with a non-zero status.

#### Scenario: Token missing
- **WHEN** the client is started without `--token` and without `VAULTSYNC_TOKEN`
- **THEN** it prints the usage line and exits with status 1

### Requirement: Mirrors a folder
The client SHALL sync the given folder with the vault in both directions, and SHALL watch the folder, including subfolders, so that local changes are pushed as they happen.

#### Scenario: File edited in the folder
- **WHEN** a file in the mirrored folder is changed by another program
- **THEN** the change reaches the other devices of the vault

#### Scenario: Change from another device
- **WHEN** a note is changed in Obsidian on another device
- **THEN** the file in the mirrored folder is updated

### Requirement: State lives inside the folder
The client SHALL keep its sync state in `.vaultsync/state.json` inside the mirrored folder, where the dot-folder rule keeps it from being synced.

#### Scenario: Restart
- **WHEN** the client is stopped and started again on the same folder
- **THEN** it resumes from its saved state and downloads only what changed meanwhile

### Requirement: Files are replaced atomically
The client SHALL write a received file to a temporary file in the same folder and rename it into place, and SHALL set the file's modification time to the one the change carries.

#### Scenario: Reader during a write
- **WHEN** another program reads a file while the client is updating it
- **THEN** it sees either the old or the new content, never a partial file

### Requirement: Hidden entries are skipped
The client SHALL NOT list or sync files and folders whose names start with a dot.

#### Scenario: Git folder inside the mirror
- **WHEN** the mirrored folder contains a `.git` directory
- **THEN** none of its files are pushed

### Requirement: Reports status and stops cleanly
The client SHALL print each status change and engine log line to standard output, and on `SIGINT` or `SIGTERM` SHALL stop the engine, saving its state, before exiting.

#### Scenario: Interrupted with Ctrl+C
- **WHEN** the user presses Ctrl+C
- **THEN** the client prints `[stopped]` and exits with status 0
