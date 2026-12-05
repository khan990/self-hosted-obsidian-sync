# change-statistics Specification

## Purpose

What the server records about activity: how many changes and conflicts each user and device produced in each vault, kept apart from the history so that compaction does not shrink the figures, and what is known about each connected client.

## Requirements

### Requirement: Change counters
The server SHALL count every accepted change per hour, vault, user and device, in the same transaction that accepts the change. A push that is a repeat of the current head SHALL NOT be counted.

#### Scenario: Three accepted pushes
- **WHEN** one device has three pushes accepted in the same hour
- **THEN** the counter for that hour, vault, user and device reads 3

#### Scenario: Repeated push
- **WHEN** a device repeats a push whose `hash` already is the head
- **THEN** no counter changes

### Requirement: Conflict counters
The server SHALL count every push it rejects with reason `conflict`, per hour, vault, user and device.

#### Scenario: Two devices edit the same note
- **WHEN** device B's push is rejected with `conflict` because device A's push was accepted first
- **THEN** device B's conflict counter increases by one and device A's does not

### Requirement: Counters survive compaction
History compaction SHALL NOT change any counter.

#### Scenario: Compaction removes intermediate versions
- **WHEN** a device has 50 pushes accepted for one note and compaction later removes 48 of those history rows
- **THEN** the counters still total 50

### Requirement: Known facts about a connected client
For every joined connection the server SHALL know the user, the device name and platform bound to the token, the vault, the time the connection joined and the remote address.

#### Scenario: Device joins
- **WHEN** a device signed in as `mira` with the device name `mira-macbook` and platform `macos` joins `research`
- **THEN** the server's list of connected clients contains an entry with exactly that user, device, platform and vault, and a join time

### Requirement: Last seen
The server SHALL record for every device the time it was last connected, updated when it joins and when it disconnects.

#### Scenario: Device goes offline
- **WHEN** a device disconnects
- **THEN** its last-seen time is the time of the disconnect and it is no longer listed as connected
