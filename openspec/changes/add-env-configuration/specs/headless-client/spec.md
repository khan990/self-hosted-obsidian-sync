## MODIFIED Requirements

### Requirement: Command-line options
The client SHALL take `--url`, `--vault` and `--dir`, and SHALL take its device token from the credentials saved by `login` in that folder or, when set, from the `VAULTSYNC_DEVICE_TOKEN` environment variable. Each of `--url`, `--vault`, `--dir` and `--device` MAY instead be given as `VAULTSYNC_URL`, `VAULTSYNC_VAULT`, `VAULTSYNC_DIR` and `VAULTSYNC_DEVICE`, in the environment or in the settings file; an option on the command line SHALL win over its variable. When a required value is missing from both it SHALL print its usage, which lists the variables, and exit with a non-zero status. The client SHALL NOT accept the former shared token.

#### Scenario: Not signed in
- **WHEN** the client is started for a folder without saved credentials and without `VAULTSYNC_DEVICE_TOKEN`
- **THEN** it prints the usage line, which names the `login` command, and exits with status 1

#### Scenario: Signed in
- **WHEN** the client is started with `--url`, `--vault` and `--dir` for a folder that holds saved credentials
- **THEN** it connects with the saved token and syncs

#### Scenario: Configured from the settings file
- **WHEN** the client is started with no options in a directory whose `.env` sets `VAULTSYNC_URL`, `VAULTSYNC_VAULT` and `VAULTSYNC_DIR`, for a folder that holds saved credentials
- **THEN** it connects to that server and syncs that folder with that vault

#### Scenario: Option beats variable
- **WHEN** `VAULTSYNC_VAULT=notes` is set and the client is started with `--vault journal`
- **THEN** it syncs the vault `journal`

### Requirement: Login command
`login` SHALL take `--url`, `--user` and `--dir`, an optional `--device` (default: the machine's host name), and the password from the `VAULTSYNC_PASSWORD` environment variable or, when that is not set, from a prompt that does not echo. `--url`, `--user`, `--dir` and `--device` MAY instead be given as `VAULTSYNC_URL`, `VAULTSYNC_USER`, `VAULTSYNC_DIR` and `VAULTSYNC_DEVICE`, and `VAULTSYNC_PASSWORD` MAY come from the settings file. On success it SHALL save the server URL, user name and device token in `.vaultsync/credentials.json` inside the folder, readable only by the owner, and SHALL print the vaults the user can sync. It SHALL NOT save the password.

#### Scenario: Successful login
- **WHEN** `login` is run with a correct username and password
- **THEN** `.vaultsync/credentials.json` exists with file mode 600, holds a token and no password, and the user's vaults are printed with their roles

#### Scenario: Wrong password
- **WHEN** `login` is run with a wrong password
- **THEN** it prints that the username or password is wrong, saves nothing and exits with status 1

#### Scenario: Login from the settings file
- **WHEN** `login` is run with no options in a directory whose `.env` sets `VAULTSYNC_URL`, `VAULTSYNC_USER`, `VAULTSYNC_DIR` and `VAULTSYNC_PASSWORD`
- **THEN** it signs in without prompting and saves the credentials, which contain no password
