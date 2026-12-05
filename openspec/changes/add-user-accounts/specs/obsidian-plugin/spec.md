## MODIFIED Requirements

### Requirement: Settings
While signed out, the plugin's settings SHALL offer a "Sign in" button and the "Keep syncing in the background" switch (on by default). While signed in, they SHALL show the sync status, the account and server, the vault with the user's role and a "Switch" control, the device name, the number of changes sent and received today, an "Enable sync" switch, the "Keep syncing in the background" switch, a "Reconnect" button and "Sign out of this device". The settings SHALL NOT contain a field for typing a token or a vault name.

#### Scenario: First install
- **WHEN** the plugin is enabled for the first time
- **THEN** sync is off, the plugin is signed out, and a device name of the form `device-xxxxxx` has been generated and saved as the suggestion for sign-in

#### Scenario: Turning sync on
- **WHEN** a signed-in user with a chosen vault turns on "Enable sync"
- **THEN** the plugin connects and starts syncing without restarting Obsidian

#### Scenario: Sign out
- **WHEN** the user chooses "Sign out of this device"
- **THEN** sync stops, the server is asked to revoke the token, the token is removed from the saved settings, and the vault's files and saved sync state are left as they are

### Requirement: Settings are checked before connecting
The plugin SHALL NOT connect unless it is signed in and a vault has been chosen; otherwise it SHALL show the status `error` and tell the user to sign in or choose a vault.

#### Scenario: Signed out
- **WHEN** sync is enabled while the plugin is signed out
- **THEN** no connection is attempted and a notice asks the user to sign in

#### Scenario: Token no longer valid
- **WHEN** the server answers the plugin's token with `invalid token`
- **THEN** sync stops, the status reads `error`, and the settings offer "Sign in" again without removing any file

### Requirement: Plugin data stays out of sync
The plugin SHALL keep its settings and its sync state (`sync-state.json`) in its own plugin folder, which is in a dot-folder and therefore never synced. The device token is stored there in plain text. The plugin SHALL NOT store the password anywhere.

#### Scenario: Two devices with different device names
- **WHEN** two devices sync the same vault
- **THEN** each keeps its own settings and state, and neither receives the other's

#### Scenario: After sign-in
- **WHEN** the user has signed in
- **THEN** the saved settings contain the server URL, user name, device name and token, and do not contain the password

## ADDED Requirements

### Requirement: Sign-in dialog
The plugin SHALL offer a sign-in dialog with the server address, username, password (hidden) and device name. It SHALL show whether the server address is reachable before the user submits, and SHALL show the reason when sign-in fails, keeping what the user typed except the password.

#### Scenario: Server reachable
- **WHEN** the user enters an address whose `/health` answers `ok`
- **THEN** the dialog marks the address as reachable

#### Scenario: Wrong password
- **WHEN** the server answers the sign-in with 401
- **THEN** the dialog stays open, says that the username or password is wrong, and clears only the password field

#### Scenario: Too many attempts
- **WHEN** the server answers the sign-in with 429
- **THEN** the dialog says to wait before trying again

#### Scenario: Server too old
- **WHEN** the sign-in endpoint answers 404
- **THEN** the dialog says the server is older than the plugin and must be upgraded

### Requirement: Choosing a vault
After sign-in the plugin SHALL show the vaults the server lists for the user, each with its role, file count, size and last change, and SHALL let the user choose one or start a new vault from the current folder. The plugin SHALL NOT ask the user to type the name of an existing vault.

#### Scenario: User has three vaults
- **WHEN** the server lists `team-wiki`, `research` and `archive-2025` for the user
- **THEN** the dialog shows those three with their roles and nothing else to pick from

#### Scenario: User has no vaults
- **WHEN** the server lists no vaults
- **THEN** the dialog says so and offers only to start a new vault or sign out

#### Scenario: New vault
- **WHEN** the user chooses to start a new vault and enters a valid, unused name
- **THEN** the vault is created on the server with the user as owner, and sync starts with it

#### Scenario: New vault name taken
- **WHEN** the server answers the creation with 409
- **THEN** the dialog says the name is taken and lets the user try another

### Requirement: Joining a folder that already has files
Before the plugin joins a vault from a folder that contains files and has no saved sync state for that vault, it SHALL tell the user how many files the folder has, that they will be merged with the vault and that nothing will be deleted, and SHALL proceed only when the user confirms. When the folder is empty, or has saved state for the same copy of that vault, the plugin SHALL NOT ask.

#### Scenario: Empty vault folder
- **WHEN** the user picks a vault in a new, empty Obsidian vault
- **THEN** sync starts without a confirmation

#### Scenario: Folder with notes
- **WHEN** the user picks a vault in a folder with 40 notes and no saved sync state
- **THEN** a confirmation states the count and the merge, and cancelling leaves the plugin signed in with no vault chosen and no file changed

#### Scenario: Upgrade from 0.1
- **WHEN** a user who synced `research` with 0.1 signs in and picks `research`
- **THEN** sync resumes from the saved state without a confirmation and without downloading the vault again

### Requirement: First sync progress
While the first catch-up of a newly joined vault runs, the plugin SHALL show its progress as files finished out of the total. Closing the progress dialog SHALL NOT stop sync.

#### Scenario: Dialog closed during download
- **WHEN** the user closes the progress dialog at 62 percent
- **THEN** sync continues and the status bar keeps showing `syncing…` until it is done

### Requirement: Switching vaults
"Switch" SHALL show the vault list again. Choosing a different vault SHALL stop sync and discard the saved sync state for the previous vault, and SHALL then apply the rule for joining a folder that already has files.

#### Scenario: Switch in a folder with notes
- **WHEN** the user switches from `research` to `journal` in a folder that holds the notes of `research`
- **THEN** the confirmation about merging the folder's files with `journal` is shown before anything is sent

### Requirement: Read-only vaults are marked
When the user's role in the chosen vault is `reader`, the plugin SHALL show "read only" in the status bar and in the settings.

#### Scenario: Reader
- **WHEN** sync is running on a vault where the user is a reader
- **THEN** the status bar reads `Sync: synced (read only)`

### Requirement: Settings from 0.1 are migrated
When the plugin loads settings that hold a token but no user name, it SHALL treat itself as signed out, remove that token from the saved settings, keep the server URL, vault name and device name as suggestions for sign-in, and leave the vault's files and saved sync state untouched.

#### Scenario: First start after upgrading the plugin
- **WHEN** the 0.2 plugin starts with 0.1 settings
- **THEN** it does not connect, the status bar asks the user to sign in, and the sign-in dialog is pre-filled with the saved server address and device name
