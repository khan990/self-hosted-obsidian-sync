## MODIFIED Requirements

### Requirement: Configuration through environment variables
The server SHALL read its data directory from `VAULTSYNC_DATA` (default `./data`), its port from `PORT` (default 8787) and, for the first start only, the bootstrap administrator from `VAULTSYNC_ADMIN_USER` (default `admin`) and `VAULTSYNC_ADMIN_PASSWORD`, and SHALL create the data directory when it does not exist. The server SHALL ignore `VAULTSYNC_TOKEN` and, when it is set, SHALL log once that it is no longer used.

#### Scenario: Defaults
- **WHEN** the server is started on an empty data directory with only `VAULTSYNC_ADMIN_PASSWORD` set
- **THEN** it listens on port 8787, keeps its data in `./data` and has an administrator named `admin`

#### Scenario: Leftover shared token
- **WHEN** the server is started with `VAULTSYNC_TOKEN` still set
- **THEN** it starts, logs that the variable is no longer used, and does not accept that value as a token

### Requirement: Docker image
The project SHALL provide a Dockerfile that builds an image running the compiled server as a non-root user, with the built dashboard included, `/data` as a volume and port 8787 exposed.

#### Scenario: Running the image
- **WHEN** the image is run with `VAULTSYNC_ADMIN_PASSWORD` set and a volume mounted at `/data`
- **THEN** the server listens on port 8787, stores its data in the volume and serves the dashboard at `/admin`

### Requirement: Embeddable server
The server SHALL be creatable from code through `createSyncServer(options)`, which takes the data directory and an optional bootstrap administrator `{user, password}` and returns its HTTP server (not yet listening), a function to run compaction, and a function to close it. The end-to-end tests rely on this.

#### Scenario: Test starts a server on a free port
- **WHEN** a test calls `createSyncServer` with a temporary data directory and a bootstrap administrator, and listens on port 0
- **THEN** it gets a working server on which that administrator can sign in, and that it can later close completely

## ADDED Requirements

### Requirement: API and dashboard on the same port
The server SHALL serve the JSON API under `/api` and the dashboard under `/admin` on the same port as the WebSocket and the blob endpoints. JSON request bodies SHALL be limited to 64 KB, and the limit on blob uploads SHALL be unaffected.

#### Scenario: Oversized JSON body
- **WHEN** a 1 MB JSON body is posted to an `/api` endpoint
- **THEN** the server answers 413

#### Scenario: Large blob upload still works
- **WHEN** a 5 MB blob is uploaded by an editor
- **THEN** the server answers 201

#### Scenario: Dashboard files are missing
- **WHEN** the server is started from a build without the dashboard files
- **THEN** sync and the API work, and `/admin` answers 404
