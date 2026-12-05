# admin-api Specification

## Purpose

The HTTP API under `/api/admin` that administrators use, through the dashboard, to see connected clients and change statistics and to manage users, devices and vault members.

## Requirements

### Requirement: Administrators only
Every endpoint under `/api/admin` SHALL answer 401 without a valid token and 403 with a valid token of a user who is not an administrator.

#### Scenario: Ordinary user
- **WHEN** a signed-in user without the administrator flag requests `GET /api/admin/overview`
- **THEN** the server answers 403

### Requirement: Overview
The server SHALL answer `GET /api/admin/overview?from=<ms>&to=<ms>` with: the number of connected clients and of known devices; the number of vaults and of vaults with at least one connected client; the total stored bytes; the total changes and conflicts in the range; and the changes in the range grouped by user and, within each user, by device.

#### Scenario: Two users changed notes today
- **WHEN** in the range `mira` had 412 changes from `mira-macbook` and 38 from `mira-iphone`, and `tomas` had 357 from `tomas-thinkpad`
- **THEN** the overview reports 807 changes, lists `mira` with 450 split as 412 and 38, and `tomas` with 357

#### Scenario: Range missing
- **WHEN** the overview is requested without `from` and `to`
- **THEN** the server uses the last 24 hours

### Requirement: Clients
The server SHALL answer `GET /api/admin/clients` with every connected client (device id and name, platform, user, vault, join time, changes in the last 24 hours) and every known device that is not connected (device id and name, platform, user, last-seen time).

#### Scenario: One device online, one offline
- **WHEN** `mira-macbook` is joined to `research` and `noor-laptop` disconnected two hours ago
- **THEN** the answer lists `mira-macbook` as connected with its vault and join time, and `noor-laptop` as offline with its last-seen time

### Requirement: User management
The server SHALL offer: `GET /api/admin/users` (name, administrator flag, disabled flag, device count, changes in the last 24 hours); `POST /api/admin/users` taking `{name, password, admin?}`; `GET /api/admin/users/:name?from&to` (the user's devices with last-seen time, vault memberships, and changes and conflicts in the range per device and per vault); and `PATCH /api/admin/users/:name` taking any of `{password, admin, disabled}`.

#### Scenario: Create a user
- **WHEN** an administrator posts `{name: "ines", password: "a-long-password"}`
- **THEN** the server answers 201 and `ines` can sign in with that password

#### Scenario: Reset a password
- **WHEN** an administrator patches a user with a new password
- **THEN** the new password works, the old one does not, and the user's existing device tokens stay valid

#### Scenario: Unknown user
- **WHEN** an administrator requests the detail of a user that does not exist
- **THEN** the server answers 404

### Requirement: Device revocation
The server SHALL revoke a device on `DELETE /api/admin/devices/:id` and answer 204, or 404 when no such device exists.

#### Scenario: Revoke
- **WHEN** an administrator deletes the device `mira-iphone`
- **THEN** the server answers 204, the device's token stops working and the device no longer appears among known devices

### Requirement: Vault management
The server SHALL answer `GET /api/admin/vaults` with every vault's name, file count, stored bytes, time of last change, members with roles and number of connected clients. The server SHALL set a membership on `PUT /api/admin/vaults/:vault/members/:user` taking `{role}` and remove one on `DELETE` of the same path, and SHALL refuse to remove or demote a vault's last owner.

#### Scenario: Add a member
- **WHEN** an administrator puts `{role: "editor"}` for user `ines` on vault `team-wiki`
- **THEN** the server answers 204 and `ines` sees `team-wiki` with role `editor` in `GET /api/vaults`

#### Scenario: Last owner
- **WHEN** an administrator removes the only owner of a vault
- **THEN** the server answers 409 and the membership stays

#### Scenario: Invalid role
- **WHEN** a membership is put with the role `manager`
- **THEN** the server answers 400

### Requirement: No secrets in responses
No admin endpoint SHALL return a password hash, a token or a token hash.

#### Scenario: User detail
- **WHEN** an administrator requests a user's detail
- **THEN** the response contains device names and ids but no token or hash value
