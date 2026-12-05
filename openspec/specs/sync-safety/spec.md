# sync-safety Specification

## Purpose

Safeguards that stop sync from destroying data when something around it goes wrong: a vault that is not fully there, a server that was wiped or swapped, or a server or peer that sends hostile paths or wrong content. Deleting is the least recoverable action, so each rule errs on the side of keeping files.

## Requirements

### Requirement: Mass deletion pauses sync
When a scan finds that 20 or more synced files, and more than half of all synced files, are missing locally, the engine SHALL NOT push those deletions unless the host confirms them. Without confirmation it SHALL stop with the status `error` and a message giving the counts.

#### Scenario: Vault folder is empty or unmounted
- **WHEN** a device connects while most of its vault's files are missing from disk
- **THEN** nothing is deleted on the server or on other devices, and the device reports that sync is paused

#### Scenario: User confirms
- **WHEN** the host confirms that the files were deleted on purpose
- **THEN** the deletions are pushed

#### Scenario: A few files deleted
- **WHEN** five files of a hundred are missing locally
- **THEN** their deletion is pushed without asking

### Requirement: A different server never causes local deletions
When the `welcome` carries an `epoch` different from the one in the device's state, the engine SHALL forget all its bases before applying anything, so that every local file is treated as new rather than as a file the server deleted.

#### Scenario: Server data was wiped
- **WHEN** a device that was in sync reconnects to a server whose data directory was deleted
- **THEN** no local file is deleted and the device pushes its files to the new vault

### Requirement: Paths cannot escape the vault
The engine SHALL ignore any path from the server that breaks the protocol's path rules, and the headless client's file access SHALL additionally refuse any path that resolves outside its folder.

#### Scenario: Hostile server
- **WHEN** a server sends a head for the path `../../etc/passwd`
- **THEN** the device writes nothing

### Requirement: Synced content cannot change the app's own code
Because paths in dot-folders are never written, a server or another device SHALL NOT be able to alter a device's Obsidian settings, plugins or themes through sync.

#### Scenario: Attempt to plant a plugin
- **WHEN** a head arrives for a file under `.obsidian/plugins/`
- **THEN** it is ignored

### Requirement: Wrong content never reaches the vault
Content whose SHA-256 does not match the hash it was announced with SHALL NOT be written to a device's vault nor stored by the server.

#### Scenario: Tampered inline content
- **WHEN** a `change` carries `data` that does not match its `hash`
- **THEN** the device does not write it

### Requirement: Remote deletes are recoverable in Obsidian
When a synced change deletes a file, the Obsidian plugin SHALL move it to the trash the user configured in Obsidian instead of deleting it permanently.

#### Scenario: Note deleted on another device
- **WHEN** a note is deleted on device A and device B runs the plugin
- **THEN** on device B the note goes to the configured trash
