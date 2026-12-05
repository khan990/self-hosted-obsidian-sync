## MODIFIED Requirements

### Requirement: One head per path
For every vault and path the server SHALL keep at most one head: the content hash (null when the file is deleted), the sequence number of the change that set it, the file's size and modification time, and the names of the user and the device that pushed it. A head set before user accounts existed SHALL have no user.

#### Scenario: A file is deleted
- **WHEN** a push with a null `hash` is accepted for a path
- **THEN** the head of that path remains, with a null hash and a new sequence number

#### Scenario: Who changed it
- **WHEN** a push from user `mira` on device `mira-macbook` is accepted
- **THEN** the head records the user `mira` and the device `mira-macbook`

### Requirement: History of accepted changes
The server SHALL append every accepted change to a history, with the time it was accepted and the user and device that pushed it, so that earlier versions remain recoverable until compaction removes them. Sync itself SHALL NOT depend on the history.

#### Scenario: A note is edited twice
- **WHEN** two successive pushes for `note.md` are accepted
- **THEN** the history holds a row for each, and the head points at the later one

#### Scenario: Two users edit the same note
- **WHEN** `mira` and then `tomas` have a push for `note.md` accepted
- **THEN** the history holds one row attributed to `mira` and a later one attributed to `tomas`

## ADDED Requirements

### Requirement: Additive database upgrade
The server SHALL upgrade a database written by an earlier release in place when it starts, by adding tables and nullable columns only, and SHALL leave every vault's heads, history, epoch and sequence number unchanged.

#### Scenario: Upgrade
- **WHEN** a 0.2 server starts on a 0.1 data directory
- **THEN** every vault has the same epoch, sequence number and heads as before, and a device with saved state for that vault receives only the heads after its saved sequence number

#### Scenario: Roll back
- **WHEN** a 0.1 server is started on a data directory that a 0.2 server has upgraded and written to
- **THEN** it starts and serves the vaults, including the changes made under 0.2
