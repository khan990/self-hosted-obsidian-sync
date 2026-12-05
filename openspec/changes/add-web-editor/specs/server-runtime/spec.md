## ADDED Requirements

### Requirement: Web editor on the same port
The server SHALL serve the built web editor under `/app` on the same port as the API, with a `Content-Security-Policy` that allows scripts only from its own origin. When the editor files are not present, `/app` SHALL answer 404 and everything else SHALL work.

#### Scenario: Build without the editor
- **WHEN** the server is started from a build that has no editor files
- **THEN** sync, the API and the dashboard work, and `/app/` answers 404

#### Scenario: Docker image
- **WHEN** the project's Docker image is run
- **THEN** `/app/` serves the editor

### Requirement: Clients of a vault
The server SHALL answer `GET /api/vaults/:vault/clients` with the devices currently connected to that vault, each with its device name, user and platform, for any member of the vault, and SHALL answer 404 for a caller who is not a member.

#### Scenario: Three devices connected
- **WHEN** a member requests the clients of a vault to which three devices are connected
- **THEN** the answer lists those three devices

#### Scenario: Not a member
- **WHEN** a signed-in user requests the clients of a vault they are not a member of
- **THEN** the server answers 404
