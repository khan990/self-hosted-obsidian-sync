# vault-membership Specification

## Purpose

Which users may use which vaults, and what each may do there. A vault is created explicitly and has members, each with a role: owners and editors can change the vault, readers only receive it.

## Requirements

### Requirement: Vaults are created explicitly
The server SHALL create a vault only through `POST /api/vaults` with a valid vault name, and SHALL make the caller its owner. The server SHALL answer 409 when the name is taken.

#### Scenario: New vault
- **WHEN** a signed-in user posts `{name: "research"}` and no such vault exists
- **THEN** the server answers 201, the vault exists with a new epoch and sequence number 0, and the caller is its owner

#### Scenario: Name taken
- **WHEN** a user posts a vault name that already exists, whether or not they are a member of it
- **THEN** the server answers 409 and changes nothing

### Requirement: Roles
Every membership SHALL carry one role: `owner`, `editor` or `reader`. Owners and editors SHALL be able to join a vault, receive changes, download and upload blobs, and push. Readers SHALL be able to join, receive changes and download blobs, and SHALL NOT be able to upload blobs or push.

#### Scenario: Reader pushes
- **WHEN** a device whose user is a reader of the vault sends a well-formed push
- **THEN** the server answers `reject` with reason `read-only` and the head does not change

#### Scenario: Reader uploads a blob
- **WHEN** a device whose user is a reader sends `PUT` to a blob URL of that vault
- **THEN** the server answers 403 and stores nothing

#### Scenario: Editor pushes
- **WHEN** a device whose user is an editor pushes a change that names the current head as parent
- **THEN** the server answers `ack`

### Requirement: No access without membership
A user who is not a member of a vault SHALL NOT be able to join it, read or write its blobs, or learn whether it exists. Administrators are subject to the same rule for sync.

#### Scenario: Non-member requests a blob
- **WHEN** a signed-in user requests a blob URL of a vault they are not a member of
- **THEN** the server answers 404

#### Scenario: Unknown vault and forbidden vault look the same
- **WHEN** one device sends hello for a vault that does not exist and another for a vault its user is not a member of
- **THEN** both receive `error` with the message `no access to vault`

### Requirement: Listing my vaults
The server SHALL answer `GET /api/vaults` with the vaults the caller is a member of and, for each, its name, the caller's role, the number of files, the total size in bytes of its current files and the time of its last change.

#### Scenario: Member of two vaults
- **WHEN** a user who is owner of `research` and reader of `archive-2025` calls `GET /api/vaults`
- **THEN** the answer lists exactly those two vaults with the roles `owner` and `reader`

#### Scenario: No vaults yet
- **WHEN** a newly created user calls `GET /api/vaults`
- **THEN** the answer is an empty list

### Requirement: Membership changes take effect at once
When a membership is removed or changed to `reader`, the server SHALL apply the new rule to connections that are already joined: a removed member's connections to that vault SHALL be closed, and a member changed to `reader` SHALL have later pushes rejected.

#### Scenario: Member removed while connected
- **WHEN** an administrator removes a user from a vault while that user's device is joined to it
- **THEN** the device's connection is closed and it receives no further changes of that vault

### Requirement: Existing vaults get an owner on upgrade
When the bootstrap administrator is created, the server SHALL make that administrator the owner of every vault that has no members, so that no vault becomes unreachable by the upgrade.

#### Scenario: Upgrade from a server without accounts
- **WHEN** a server with the vaults `research` and `journal` and no users starts with `VAULTSYNC_ADMIN_PASSWORD` set
- **THEN** the administrator is owner of both vaults and can join them with unchanged contents, epoch and sequence number
