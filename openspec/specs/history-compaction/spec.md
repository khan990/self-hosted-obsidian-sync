# history-compaction Specification

## Purpose

Keeps the server's data directory from growing without bound. Live typing produces a new full version of a note several times a second; compaction removes the versions that existed only briefly, once they are old, together with the contents only they used.

## Requirements

### Requirement: Short-lived old versions are removed
Compaction SHALL remove a history row when it is older than the keep-all period (one hour by default) and a newer version of the same path replaced it within the stable period (five minutes by default).

#### Scenario: Keystroke-level versions
- **WHEN** a note was saved 20 times within one minute, more than an hour ago
- **THEN** compaction removes the intermediate versions and keeps the last of them

#### Scenario: Recent versions
- **WHEN** a note was saved 20 times within the last hour
- **THEN** compaction removes none of those versions

### Requirement: Lasting versions are kept
Compaction SHALL NOT remove a version that stayed current for at least the stable period, and SHALL NOT remove the latest version of any path.

#### Scenario: A version a note rested at
- **WHEN** a version of a note stayed current for ten minutes before being replaced
- **THEN** it remains in the history after compaction, however old it is

### Requirement: Unused contents are removed
Compaction SHALL delete a blob that no head and no remaining history row refers to, unless the blob was written within the keep-all period, because a recent unreferenced blob may be an upload whose push has not arrived yet.

#### Scenario: Blob of a removed version
- **WHEN** compaction removes the only history row that referred to a blob written two hours ago
- **THEN** the blob is deleted

#### Scenario: Upload in progress
- **WHEN** a blob was uploaded a minute ago and no push for it has arrived
- **THEN** compaction leaves it in place

### Requirement: Compaction never breaks sync
After compaction every device SHALL still be able to join the vault, receive all current files and continue editing.

#### Scenario: Device joins after compaction
- **WHEN** a new device joins a vault that has just been compacted
- **THEN** it receives the current content of every file

### Requirement: Runs by itself
The server SHALL run compaction once an hour without being asked, and a failed run SHALL be logged without stopping the server.

#### Scenario: Compaction fails
- **WHEN** a compaction run throws an error
- **THEN** the error is logged and the server keeps serving devices
