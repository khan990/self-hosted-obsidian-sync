# client-sync-engine Specification

## Purpose

The sync logic that runs on every device (`packages/core/src/engine.ts`). It keeps a local vault and the server in agreement by comparing three hashes per path: the base (the last version this device and the server agreed on), the local content, and the server's head. The same engine serves the Obsidian plugin and the headless client; it reaches files and its saved state only through the `VaultFS` and `StateStore` interfaces and knows nothing about Obsidian or Node.

## Requirements

### Requirement: One flow for first sync, reconnect and recovery
On every connection the engine SHALL send `hello` with its saved `epoch` and `seq`, apply every head in the `welcome` in order, then scan the vault and push every path whose content differs from its base. There SHALL be no separate initial-sync or rebuild mode.

#### Scenario: New device joins an existing vault
- **WHEN** a device with an empty folder connects to a vault that already holds files
- **THEN** it downloads every file and reports the status `idle`

#### Scenario: Device with existing files joins an empty vault
- **WHEN** a device whose folder holds notes connects to a new vault
- **THEN** it pushes every note

#### Scenario: Crash while applying changes
- **WHEN** a device stops after applying only part of a welcome
- **THEN** on the next connection it receives the changes it had not finished, because its saved `seq` advances only after a change is fully applied

### Requirement: Live changes in both directions
While connected the engine SHALL push a local change shortly after it is notified of it, and SHALL apply every `change` it receives from the server.

#### Scenario: Edit on one device
- **WHEN** a note is changed on device A while device B is connected to the same vault
- **THEN** B's copy of the note has the new content within a fraction of a second on a local network

#### Scenario: Create and delete
- **WHEN** a file is created or deleted on device A
- **THEN** it appears on or disappears from device B

#### Scenario: Binary file
- **WHEN** an image larger than 64 KB is added on device A
- **THEN** device B receives a byte-identical copy

### Requirement: Pushes are throttled, not debounced
After the first notification for a path the engine SHALL wait for the push delay (150 ms by default) and then push; later notifications for the same path during that wait SHALL NOT restart it.

#### Scenario: Continuous typing
- **WHEN** a note changes every 30 ms for several seconds
- **THEN** other devices receive intermediate versions throughout, not only after the typing stops

### Requirement: Applying a server head
For a head that differs from the base, the engine SHALL act as follows: when the local content equals the head, adopt it as base; when the local content equals the base, write or delete the file to match the server; otherwise resolve the difference as the conflict-resolution capability specifies.

#### Scenario: File unchanged locally
- **WHEN** a head arrives for a note whose local content still equals its base
- **THEN** the local file is replaced with the server's version and the base becomes the head

#### Scenario: Both sides already agree
- **WHEN** a head arrives whose hash equals the hash of the local file
- **THEN** nothing is written and the base becomes the head

#### Scenario: Echo of a write the engine made itself
- **WHEN** the engine writes a received change and the vault then reports that file as modified
- **THEN** the engine finds the content equal to the base and pushes nothing

### Requirement: Pushing a local path
The engine SHALL push a path only when its content hash differs from the base, naming the base as `parent`. Content up to 64 KB SHALL be attached to the push; larger content SHALL be uploaded to the blob endpoint first, unless the server already has it. On a `conflict` reject the engine SHALL apply the server's head and try again, at most five times for one path.

#### Scenario: Unchanged file
- **WHEN** the engine is notified about a file whose content equals its base
- **THEN** nothing is sent

#### Scenario: Rename
- **WHEN** a large file is renamed
- **THEN** the old path is pushed as a delete and the new path as a create, and the content is not uploaded again

#### Scenario: Another device changed the file first
- **WHEN** a push is rejected with reason `conflict`
- **THEN** the engine applies the returned head, which merges or creates a conflict copy, and pushes the result

### Requirement: Downloads are verified
The engine SHALL verify every received content, whether inline or downloaded, against its hash before writing it to the vault.

#### Scenario: Corrupted download
- **WHEN** downloaded bytes do not match the expected hash
- **THEN** nothing is written and the job fails

### Requirement: One job at a time
The engine SHALL run applying a welcome, applying a change, pushing a path and scanning the vault through a single queue, so that no two of them run concurrently.

#### Scenario: Change arrives during a scan
- **WHEN** a `change` arrives while the vault is being scanned
- **THEN** it is applied after the scan step in progress has finished

### Requirement: Any failure means reconnect
When a job fails, a push gets no reply within 30 seconds, or the connection is lost, the engine SHALL drop the connection and reconnect after a randomised delay that doubles from 1 second up to 30 seconds and resets after a successful welcome.

#### Scenario: Server restarts
- **WHEN** the server becomes unreachable and returns a minute later
- **THEN** the device reconnects by itself and catches up

#### Scenario: Asked to reconnect now
- **WHEN** the host calls `wake()` while the engine is waiting to reconnect
- **THEN** the engine reconnects immediately

### Requirement: Offline edits need no queue
While not connected the engine SHALL ignore local change notifications; the scan after the next welcome SHALL find every difference.

#### Scenario: Edits made while offline
- **WHEN** notes are edited, created and deleted while the device is offline
- **THEN** after reconnecting all those changes reach the server

### Requirement: Client keepalive
The engine SHALL send `ping` every 20 seconds and SHALL drop the connection when no message of any kind arrived between two pings. The check SHALL count messages rather than elapsed time.

#### Scenario: Dead connection
- **WHEN** the network silently drops and nothing arrives between two pings
- **THEN** the engine closes the connection and starts reconnecting

### Requirement: Dot-folders are not synced
The engine SHALL ignore, in both directions, every path with a segment that starts with a dot, unless the host supplies a different ignore rule.

#### Scenario: Server sends a path inside a dot-folder
- **WHEN** a head arrives for `.obsidian/plugins/x/main.js`
- **THEN** the engine writes nothing

#### Scenario: Local settings change
- **WHEN** a file under `.obsidian/` changes locally
- **THEN** nothing is pushed

### Requirement: Saved state is a cache
The engine SHALL save, per device, the `epoch`, the `seq` and for each path its base hash with the file's modification time and size, and SHALL use the time and size to skip re-hashing unchanged files during a scan. Losing the state SHALL NOT cause wrong results, only more comparing.

#### Scenario: State file deleted
- **WHEN** a device's state is lost and its folder is unchanged
- **THEN** after reconnecting the device and server agree again and no file is lost

### Requirement: Status reporting
The engine SHALL report its status to the host as one of `stopped`, `connecting`, `syncing`, `idle`, `offline` or `error`, with a detail message for errors.

#### Scenario: Wrong token
- **WHEN** the server refuses the token or the vault name
- **THEN** the engine reports `error` with the server's message and stops retrying

### Requirement: Catch-up progress
While the engine applies the heads it received in `welcome`, it SHALL report to the host how many of them it has finished and how many there are in total.

#### Scenario: First sync of a vault with 864 files
- **WHEN** a device joins a vault for the first time and the welcome carries 864 heads
- **THEN** the host is told the total of 864 and a rising count of finished heads, ending at 864

#### Scenario: Nothing to catch up
- **WHEN** the welcome carries no heads
- **THEN** the engine reports no progress and goes on to its normal status

### Requirement: Read-only vaults
When `welcome` carries the role `reader`, the engine SHALL NOT push or upload anything and SHALL keep applying changes from the server. The engine SHALL NOT delete, overwrite or revert a local edit because the vault is read-only; when the server later changes a file that was edited locally, the engine SHALL handle it as it handles any file changed on both sides. When a push is rejected with reason `read-only`, the engine SHALL NOT retry that path until the path changes again.

#### Scenario: Reader edits a note
- **WHEN** a note is edited on a device that joined as reader
- **THEN** nothing is sent to the server and the edited note stays on that device

#### Scenario: Server changes a note the reader edited
- **WHEN** another device's change arrives for a note that the reader has edited locally
- **THEN** the reader's device ends up with both versions' content, by merge or by a conflict copy, exactly as on a writable vault

#### Scenario: Role changes to reader while connected
- **WHEN** a push is answered with `reject` and reason `read-only`
- **THEN** the engine keeps the local file, does not send that push again, and reports no error status

### Requirement: Role reporting
The engine SHALL tell the host the role it was given in `welcome`.

#### Scenario: Host shows read-only
- **WHEN** the engine joins a vault as reader
- **THEN** the host is told the role `reader` before the status becomes `idle`
