## MODIFIED Requirements

### Requirement: Configuration through environment variables
The server SHALL read its data directory from `VAULTSYNC_DATA` (default `./data`), its port from `PORT` (default 8787) and, for the first start only, the bootstrap administrator from `VAULTSYNC_ADMIN_USER` (default `admin`) and `VAULTSYNC_ADMIN_PASSWORD`, and SHALL create the data directory when it does not exist. It SHALL take these from the process environment or from the settings file, with the environment winning, and SHALL refuse to start when `PORT` is not a whole number from 1 to 65535. The server SHALL ignore `VAULTSYNC_TOKEN` and, when it is set, SHALL log once that it is no longer used.

#### Scenario: Defaults
- **WHEN** the server is started on an empty data directory with only `VAULTSYNC_ADMIN_PASSWORD` set
- **THEN** it listens on port 8787, keeps its data in `./data` and has an administrator named `admin`

#### Scenario: Leftover shared token
- **WHEN** the server is started with `VAULTSYNC_TOKEN` still set
- **THEN** it starts, logs that the variable is no longer used, and does not accept that value as a token

#### Scenario: Settings from the file
- **WHEN** the server is started on an empty data directory with no settings in its environment and a `.env` in its working directory that sets `VAULTSYNC_ADMIN_PASSWORD`, `VAULTSYNC_DATA` and `PORT`
- **THEN** it listens on that port, keeps its data in that directory and the administrator can sign in with that password

#### Scenario: Invalid port
- **WHEN** the server is started with `PORT=99999`
- **THEN** it prints that `PORT` is not a port number and exits with a non-zero status without opening a port

#### Scenario: Embedding reads no variables
- **WHEN** `createSyncServer(options)` is called from code while `PORT` and `VAULTSYNC_DATA` are set in the environment and a `.env` exists
- **THEN** the server uses only the options it was given
