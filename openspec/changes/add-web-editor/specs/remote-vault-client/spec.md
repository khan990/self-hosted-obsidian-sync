## ADDED Requirements

### Requirement: Working on a vault without a local copy
The shared core SHALL provide a remote vault client that joins a vault, obtains the complete list of its current files from the server, and keeps that list up to date from the changes the server sends, without storing any file or state on the device.

#### Scenario: Listing a vault
- **WHEN** the client connects to a vault holding 30 files and 2 deleted paths
- **THEN** it reports the 30 files with their path, size, modification time and last device, and does not report the deleted paths

#### Scenario: A file appears on another device
- **WHEN** another device creates a note while the client is connected
- **THEN** the client reports the new file without being asked

#### Scenario: Reconnecting
- **WHEN** the connection drops and returns after other devices changed three files
- **THEN** the client's file list matches the server again and it reports those three paths as changed

### Requirement: Reading a file
The client SHALL return a file's content together with the hash of the version it read, and SHALL verify the content against that hash before returning it.

#### Scenario: Reading a note
- **WHEN** the client reads a path
- **THEN** it returns the bytes of the current version and that version's hash

#### Scenario: Corrupted download
- **WHEN** the downloaded bytes do not match the expected hash
- **THEN** the read fails and no content is returned

### Requirement: A write names the version it started from
The client SHALL push every write with the hash of the version the caller last read or wrote as its parent, and SHALL NOT replace a version the caller has not seen.

#### Scenario: Nobody else changed the file
- **WHEN** the caller writes new content naming the current version
- **THEN** the write is accepted and the client returns the new version's hash

#### Scenario: Large content
- **WHEN** the caller writes content larger than 64 KB
- **THEN** the client uploads it to the blob endpoint before pushing

### Requirement: Concurrent edits are merged or both kept
When a write is refused because another device changed the file first, the client SHALL, for a text file whose base, local and server versions are valid UTF-8, perform the same line-based three-way merge as the sync engine and push the result. When the changes overlap, the file is not a text file, or the base version cannot be obtained, the client SHALL write the caller's content to a conflict copy named by the conflict-copy rule and return the server's version for the original path. The caller's content SHALL never be discarded.

#### Scenario: Edits to different lines
- **WHEN** the caller changed the first line of a note and another device changed the last line meanwhile
- **THEN** the client pushes a note with both changes and returns the merged text

#### Scenario: Edits to the same line
- **WHEN** the caller and another device changed the same line
- **THEN** the original path holds the other device's version, a conflict copy holds the caller's version, and the client reports both paths

#### Scenario: Other device keeps typing
- **WHEN** a merge is pushed and rejected again because the file changed once more
- **THEN** the client merges again, at most five times, and then falls back to a conflict copy

### Requirement: Create, rename and delete
The client SHALL create a file only at a path that has no current version, SHALL rename by creating the new path and then deleting the old one, and SHALL delete only the version the caller has seen.

#### Scenario: Creating at a taken path
- **WHEN** the caller creates a note at a path where another device has just created one
- **THEN** the create is reported as "already exists" and the existing note is untouched

#### Scenario: Renaming
- **WHEN** the caller renames a note
- **THEN** other devices see the note at the new path and no longer at the old one, with the same content

#### Scenario: Deleting a file that was just edited elsewhere
- **WHEN** the caller deletes a note that another device changed after the caller last read it
- **THEN** the delete is refused and reported, and the note keeps the other device's version

### Requirement: The client never infers deletions
The client SHALL push a deletion only when the caller explicitly deletes or renames a path, and SHALL NOT push anything as a result of connecting, reconnecting or listing.

#### Scenario: Connecting to a vault
- **WHEN** the client connects, lists the files and disconnects without the caller writing anything
- **THEN** the vault has no new change

### Requirement: Read-only vaults
When the server reports the role `reader` for the vault, the client SHALL refuse writes, creates, renames and deletes locally and SHALL say why.

#### Scenario: Reader tries to save
- **WHEN** the caller writes to a vault joined as reader
- **THEN** the client refuses with "read only" and sends nothing

### Requirement: Paths outside the rules are ignored
The client SHALL ignore heads whose path breaks the protocol's path rules or lies in a dot-folder, and SHALL refuse to write such a path.

#### Scenario: Dot-folder path from the server
- **WHEN** a head arrives for `.obsidian/app.json`
- **THEN** it does not appear in the file list
