## MODIFIED Requirements

### Requirement: Command-line options
The client SHALL take `--url`, `--vault` and `--dir`, and SHALL take its device token from the credentials saved by `login` in that folder or, when set, from the `VAULTSYNC_DEVICE_TOKEN` environment variable. When a required value is missing it SHALL print its usage and exit with a non-zero status. The client SHALL NOT accept the former shared token.

#### Scenario: Not signed in
- **WHEN** the client is started for a folder without saved credentials and without `VAULTSYNC_DEVICE_TOKEN`
- **THEN** it prints the usage line, which names the `login` command, and exits with status 1

#### Scenario: Signed in
- **WHEN** the client is started with `--url`, `--vault` and `--dir` for a folder that holds saved credentials
- **THEN** it connects with the saved token and syncs

## ADDED Requirements

### Requirement: Login command
`login` SHALL take `--url`, `--user` and `--dir`, an optional `--device` (default: the machine's host name), and the password from the `VAULTSYNC_PASSWORD` environment variable or, when that is not set, from a prompt that does not echo. On success it SHALL save the server URL, user name and device token in `.vaultsync/credentials.json` inside the folder, readable only by the owner, and SHALL print the vaults the user can sync. It SHALL NOT save the password.

#### Scenario: Successful login
- **WHEN** `login` is run with a correct username and password
- **THEN** `.vaultsync/credentials.json` exists with file mode 600, holds a token and no password, and the user's vaults are printed with their roles

#### Scenario: Wrong password
- **WHEN** `login` is run with a wrong password
- **THEN** it prints that the username or password is wrong, saves nothing and exits with status 1

### Requirement: Logout command
`logout` SHALL take `--dir`, ask the server to revoke the saved token, and delete the saved credentials even when the server cannot be reached.

#### Scenario: Server unreachable
- **WHEN** `logout` is run while the server is down
- **THEN** the credentials file is deleted and the command says the token could not be revoked on the server
