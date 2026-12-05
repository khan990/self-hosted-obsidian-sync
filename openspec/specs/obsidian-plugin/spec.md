# obsidian-plugin Specification

## Purpose

The Obsidian plugin (`src/plugin/main.ts`, plugin id `vaultsync`) that runs the sync engine inside Obsidian on desktop and mobile. It adapts Obsidian's vault and editor to the engine, and gives the user settings, commands and a status display.

## Requirements

### Requirement: Settings
The plugin SHALL offer these settings: server URL, token (shown as a password field), vault name, device name, an "Enable sync" switch (off by default), a "Keep syncing in the background" switch (on by default) and a "Reconnect" button. Text values SHALL be saved with surrounding whitespace removed.

#### Scenario: First install
- **WHEN** the plugin is enabled for the first time
- **THEN** sync is off, and a device name of the form `device-xxxxxx` has been generated and saved

#### Scenario: Turning sync on
- **WHEN** the user turns on "Enable sync" with valid settings
- **THEN** the plugin connects and starts syncing without restarting Obsidian

### Requirement: Settings are checked before connecting
The plugin SHALL NOT connect unless the server URL starts with `http://` or `https://`, the token is not empty and the vault name is valid; otherwise it SHALL show the status `error` and tell the user which settings to check.

#### Scenario: Missing token
- **WHEN** sync is enabled while the token field is empty
- **THEN** no connection is attempted and a notice asks the user to check the server URL, token and vault name

### Requirement: Status display
The plugin SHALL show the sync state in the status bar as `Sync: off`, `connecting…`, `syncing…`, `synced`, `offline` or `error`, and SHALL show an error's detail as a notice for ten seconds.

#### Scenario: Everything is synced
- **WHEN** catch-up and the vault scan have finished
- **THEN** the status bar reads `Sync: synced`

### Requirement: Commands
The plugin SHALL provide the commands "Sync now", which rescans the vault and reports when done, and "Reconnect", which restarts sync with the current settings.

#### Scenario: Sync now while sync is off
- **WHEN** the user runs "Sync now" while sync is not enabled
- **THEN** a notice says VaultSync is not running

### Requirement: Keystrokes sync without waiting for a save
The plugin SHALL treat the text in an editor as the file's current content from the moment it changes, without waiting for Obsidian's autosave, for `.md`, `.markdown` and `.txt` files. That text SHALL stand in for the file until Obsidian saves it or ten seconds pass.

#### Scenario: Typing in a note
- **WHEN** the user types in a note
- **THEN** other devices receive the new text before Obsidian has written the note to disk

### Requirement: Open notes are updated in place
When a synced change arrives for a note that is open in source or live-preview mode, the plugin SHALL change the editor's text instead of the file, replacing only the part that differs so the cursor and scroll position stay where they are, and SHALL then save the view. Notes in reading mode, files containing carriage returns and non-text files SHALL be written through the vault API.

#### Scenario: Change arrives while the note is open
- **WHEN** another device changes a paragraph far from the user's cursor in an open note
- **THEN** the paragraph updates and the cursor does not move

### Requirement: Changes go through Obsidian's vault API
The plugin SHALL read and write files through Obsidian's vault API rather than the file system, creating missing folders as needed, so that Obsidian's file tree and caches see every synced change at once.

#### Scenario: New file in a new folder
- **WHEN** a synced change creates `projects/new/idea.md` and the folder does not exist
- **THEN** the folder and the note appear in Obsidian's file explorer

### Requirement: Local events drive sync
The plugin SHALL notify the engine of every file create, modify and delete. A file rename SHALL notify both the old and the new path, and a folder rename SHALL trigger a full scan.

#### Scenario: Folder renamed
- **WHEN** the user renames a folder that holds ten notes
- **THEN** the ten notes move on every other device

### Requirement: Sync starts when the vault is ready
The plugin SHALL start syncing only after Obsidian's workspace layout is ready, because the file list is incomplete before that.

#### Scenario: Obsidian starts
- **WHEN** Obsidian is still loading the vault
- **THEN** the plugin has not connected yet and pushes no deletions for files not yet listed

### Requirement: Mass-deletion confirmation
When the engine asks for confirmation of a mass deletion, the plugin SHALL show a dialog with the counts and the choices "Keep sync paused" (the default) and "Delete them everywhere". Closing the dialog SHALL count as keeping sync paused.

#### Scenario: User closes the dialog
- **WHEN** the dialog is dismissed without a choice
- **THEN** sync stays paused and nothing is deleted

### Requirement: Background sync
While "Keep syncing in the background" is on, the plugin SHALL run the engine's timers in a worker so they are not slowed down when the window is hidden, and on desktop SHALL ask the app not to throttle the window, restoring the default when the setting or the plugin is turned off. Where either measure is unavailable the plugin SHALL fall back to normal behaviour without failing.

#### Scenario: Obsidian is minimised on desktop
- **WHEN** the Obsidian window has been minimised for ten minutes with the setting on
- **THEN** changes from other devices are still applied and local changes still pushed at normal speed

### Requirement: Immediate reconnect on return
The plugin SHALL ask the engine to reconnect at once when the network comes back, the window gains focus, or the app becomes visible again.

#### Scenario: Phone is unlocked
- **WHEN** Obsidian mobile returns to the foreground after being suspended
- **THEN** the plugin reconnects immediately and catches up

### Requirement: Plugin data stays out of sync
The plugin SHALL keep its settings and its sync state (`sync-state.json`) in its own plugin folder, which is in a dot-folder and therefore never synced. The token is stored there in plain text.

#### Scenario: Two devices with different device names
- **WHEN** two devices sync the same vault
- **THEN** each keeps its own settings and state, and neither receives the other's
