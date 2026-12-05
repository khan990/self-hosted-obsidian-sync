## ADDED Requirements

### Requirement: Workspace origin setting
The server SHALL read an optional workspace origin from `VAULTSYNC_WORKSPACE_ORIGIN`. When it is not set, every workspace path (`/_vaultsync/*` and `/api/workspace/*`) SHALL answer 404. When it is set, it SHALL be an `https://` origin, or `http://localhost` with an optional port, and the server SHALL refuse to start with any other value.

#### Scenario: Not configured
- **WHEN** the server is started without `VAULTSYNC_WORKSPACE_ORIGIN`
- **THEN** `GET /_vaultsync/login` and `GET /api/workspace/verify` answer 404, and sync, the API and the dashboard work as before

#### Scenario: Configured
- **WHEN** the server is started with `VAULTSYNC_WORKSPACE_ORIGIN=https://obsidian.example.com`
- **THEN** the sign-in page is served at `/_vaultsync/login`

#### Scenario: Insecure origin
- **WHEN** the server is started with `VAULTSYNC_WORKSPACE_ORIGIN=http://obsidian.example.com`
- **THEN** it prints an error that the workspace origin must use HTTPS and exits with a non-zero status

### Requirement: Compose file
The project SHALL provide a Compose file that runs the VaultSync server image with its data in a named volume and its port published, configured through an `.env` file for which an example is provided.

#### Scenario: First start with Compose
- **WHEN** a self-hoster copies `.env.example` to `.env`, sets the administrator password and runs `docker compose up -d`
- **THEN** the server is reachable on the published port and its data is in a named volume
