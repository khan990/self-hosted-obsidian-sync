# version-store Specification

## Purpose

What the server remembers about each vault and how it decides whether a pushed change is accepted. Every version of a file is identified by the SHA-256 of its content; the server keeps one current version (the "head") per path plus a history of accepted changes, in the SQLite database `vaultsync.db`. The database layout is a compatibility surface: existing data directories must keep working.

## Requirements

### Requirement: One head per path
For every vault and path the server SHALL keep at most one head: the content hash (null when the file is deleted), the sequence number of the change that set it, the file's size and modification time, and the name of the device that pushed it.

#### Scenario: A file is deleted
- **WHEN** a push with a null `hash` is accepted for a path
- **THEN** the head of that path remains, with a null hash and a new sequence number

### Requirement: A push must name the version it replaces
The server SHALL accept a push only when its `parent` equals the current head's hash for that path (null when there is no head or the head is a delete). The decision and the resulting update SHALL happen in a single database transaction, so that two devices pushing the same path at the same moment are decided one after the other.

#### Scenario: Parent matches
- **WHEN** the head of `note.md` has hash H1 and a push names parent H1 and hash H2
- **THEN** the head becomes H2 with the next sequence number

#### Scenario: Another device got there first
- **WHEN** the head of `note.md` has hash H3 and a push names parent H1 and hash H2
- **THEN** the push is refused, the head stays H3, and the refusal carries the current head

### Requirement: Repeating a push is harmless
When a push names a `hash` equal to the current head, the server SHALL report success with the existing sequence number and SHALL NOT record a new change.

#### Scenario: Lost acknowledgement
- **WHEN** a device pushes content that was already accepted, because it never received the first `ack`
- **THEN** the server acks with the sequence number of the existing head and sends no `change`

### Requirement: Sequence numbers
Each vault SHALL have a sequence number that starts at 0 and increases by exactly one with every accepted change. A device SHALL be able to ask for all heads changed after a given sequence number.

#### Scenario: Catching up
- **WHEN** a vault is at sequence 30 and a device asks for changes since 27
- **THEN** it receives the heads whose sequence numbers are 28, 29 and 30, in that order

### Requirement: Epoch
Each vault SHALL have a random `epoch` id that is created with the vault and never changes, so a device can tell whether it is talking to the same copy of the vault it last synced with.

#### Scenario: Server data was wiped
- **WHEN** the data directory is deleted and a vault of the same name is created again
- **THEN** the new vault has a different `epoch`

### Requirement: History of accepted changes
The server SHALL append every accepted change to a history, with the time it was accepted, so that earlier versions remain recoverable until compaction removes them. Sync itself SHALL NOT depend on the history.

#### Scenario: A note is edited twice
- **WHEN** two successive pushes for `note.md` are accepted
- **THEN** the history holds a row for each, and the head points at the later one

### Requirement: Durable writes
The database SHALL run in write-ahead-log mode with full synchronisation, so an acknowledged change survives a crash or power loss of the server.

#### Scenario: Crash after an ack
- **WHEN** the server process is killed immediately after sending an `ack`
- **THEN** the acknowledged head is present when the server starts again
