# server-runtime Specification

## Purpose

How the VaultSync server is configured, started, observed and stopped. The server is a NestJS application that is compiled before it runs and is meant to sit behind an HTTPS reverse proxy.

## Requirements

### Requirement: Configuration through environment variables
The server SHALL read its token from `VAULTSYNC_TOKEN`, its data directory from `VAULTSYNC_DATA` (default `./data`) and its port from `PORT` (default 8787), and SHALL create the data directory when it does not exist.

#### Scenario: Defaults
- **WHEN** the server is started with only `VAULTSYNC_TOKEN` set
- **THEN** it listens on port 8787 and keeps its data in `./data`

### Requirement: One port for everything
The server SHALL serve the WebSocket at `/ws` and the HTTP endpoints on the same port, and SHALL refuse a WebSocket upgrade on any other path.

#### Scenario: Upgrade on another path
- **WHEN** a client requests a WebSocket upgrade at `/other`
- **THEN** the connection is not upgraded

### Requirement: Health endpoint
The server SHALL answer `GET /health` with status 200 and the plain-text body `ok`, without requiring a token.

#### Scenario: Uptime check
- **WHEN** a load balancer requests `/health`
- **THEN** it receives 200 and `ok`

### Requirement: Clean shutdown
On `SIGINT` or `SIGTERM` the server SHALL stop accepting connections, close the open ones, close the database and exit.

#### Scenario: Container stop
- **WHEN** the process receives `SIGTERM` while devices are connected
- **THEN** it exits promptly and the database is closed cleanly

### Requirement: All data in one directory
Everything the server stores SHALL live in the data directory, as the database `vaultsync.db` and the folder `blobs/`, so that copying the directory is a complete backup.

#### Scenario: Restore from a copy
- **WHEN** a server is started on a copy of another server's data directory
- **THEN** devices of the original vaults can connect and sync without re-uploading

### Requirement: Docker image
The project SHALL provide a Dockerfile that builds an image running the compiled server as a non-root user, with `/data` as a volume and port 8787 exposed.

#### Scenario: Running the image
- **WHEN** the image is run with `VAULTSYNC_TOKEN` set and a volume mounted at `/data`
- **THEN** the server listens on port 8787 and stores its data in the volume

### Requirement: Embeddable server
The server SHALL be creatable from code through `createSyncServer(options)`, which returns its HTTP server (not yet listening), a function to run compaction, and a function to close it. The end-to-end tests rely on this.

#### Scenario: Test starts a server on a free port
- **WHEN** a test calls `createSyncServer` with a temporary data directory and listens on port 0
- **THEN** it gets a working server that it can later close completely
