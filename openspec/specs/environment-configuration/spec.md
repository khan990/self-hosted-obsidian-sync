# environment-configuration Specification

## Purpose

How settings reach the server and the headless client: a `.env` file and the process environment, the declaration of every variable in sections, validation at start, optional sections that stay off until their variables are provided, and the command that checks it all.

## Requirements

### Requirement: One settings file
The server and the headless client SHALL load settings from a file named `.env` in their current working directory when it exists, or from the file named by `VAULTSYNC_ENV_FILE` when that variable is set. They SHALL NOT search parent directories. When `VAULTSYNC_ENV_FILE` names a file that does not exist, the process SHALL exit with an error naming that path.

#### Scenario: File in the working directory
- **WHEN** the server is started in a directory whose `.env` contains `PORT=9100`, with `PORT` not set in the environment
- **THEN** it listens on port 9100

#### Scenario: No file
- **WHEN** the server is started in a directory without a `.env`, with its settings in the environment
- **THEN** it starts exactly as it would have before settings files existed

#### Scenario: A file in a parent directory is not read
- **WHEN** the server is started in a directory without a `.env` whose parent directory has one
- **THEN** the parent's file has no effect

#### Scenario: Named file is missing
- **WHEN** `VAULTSYNC_ENV_FILE` names a path that does not exist
- **THEN** the process prints an error naming the path and exits with a non-zero status

### Requirement: The environment wins over the file
A variable set in the process environment SHALL take precedence over the same variable in the file.

#### Scenario: Override for one run
- **WHEN** the file contains `PORT=9100` and the server is started with `PORT=9200` in its environment
- **THEN** it listens on port 9200

### Requirement: Declared variables in sections
Every variable the project reads SHALL be declared once, with its kind, whether it is required, its default, whether it is secret and a description, in a section named after the part it configures. The sections SHALL be `server` and `client`, plus any optional sections.

#### Scenario: Server and client settings are separate
- **WHEN** the file holds a valid `server` section and an invalid value for a `client` variable
- **THEN** the server starts, and the client refuses to start

### Requirement: Validation at start
A process SHALL validate every variable of the sections it uses before doing anything else, and when any is invalid SHALL print one line per problem, each naming the variable and where its value came from, and exit with a non-zero status. An empty or whitespace-only value SHALL count as not set.

#### Scenario: Port is not a number
- **WHEN** the server is started with `PORT=80a`
- **THEN** it prints that `PORT` is not a port number, opens no port, creates no data directory and exits with a non-zero status

#### Scenario: Several problems at once
- **WHEN** two variables of the same section are invalid
- **THEN** both are reported in the same run

#### Scenario: Empty value
- **WHEN** the file contains `PORT=` with nothing after the equals sign
- **THEN** the server uses the default port

### Requirement: Secrets are never printed
A variable declared secret SHALL never have its value written to the log, an error message or the output of the check command. Messages MAY say that it is set and how long it is.

#### Scenario: Check command with a password in the file
- **WHEN** the check command is run and the file sets `VAULTSYNC_ADMIN_PASSWORD`
- **THEN** its output shows that the variable is set and does not contain the password

#### Scenario: Start-up log
- **WHEN** the server starts with settings from a file
- **THEN** the log names the file that was read and contains none of its values

### Requirement: Optional sections
A section declared optional SHALL be off when none of its variables has a value, and then nothing belonging to that part SHALL be set up and no warning SHALL be given. It SHALL be on when at least one of its variables has a value, or, for a section that names a switch variable, exactly when that variable has a value. When a section is on and one of its required variables is missing, the process SHALL refuse to start and SHALL name the section and the missing variables.

#### Scenario: Nothing provided
- **WHEN** no variable of an optional section is set
- **THEN** the section is reported as off, the process starts, and the part is not set up

#### Scenario: Fully provided
- **WHEN** every required variable of an optional section is set and valid
- **THEN** the section is reported as on and the part receives its settings

#### Scenario: Half provided
- **WHEN** one variable of an optional section is set and another required one is not
- **THEN** the process exits with a non-zero status and the message names the section and the missing variable

#### Scenario: Defaults do not switch a section on
- **WHEN** an optional section has a variable with a default and none of its variables is set
- **THEN** the section is off

#### Scenario: Switch variable unset
- **WHEN** a section names a switch variable, that variable is not set, and another of the section's variables is
- **THEN** the section is off and one notice says the other variable is ignored

### Requirement: Unknown variables
The process SHALL ignore variables it does not declare, so that the same file can hold settings for other tools. It SHALL print one notice naming any undeclared variable whose name starts with `VAULTSYNC_`.

#### Scenario: Another tool's variable
- **WHEN** the file contains `COMPOSE_PROJECT_NAME=vaultsync`
- **THEN** the server starts and says nothing about it

#### Scenario: Misspelt variable
- **WHEN** the file contains `VAULTSYNC_DATAA=/srv/data`
- **THEN** the server starts with the default data directory and prints a notice naming `VAULTSYNC_DATAA`

### Requirement: Example file
The repository SHALL contain a committed `.env.example` that lists every declared variable exactly once under its section, with its description, its default and whether it is required, and in which every variable of an optional section is commented out. `.env` SHALL be ignored by Git and left out of the Docker build context.

#### Scenario: Copy and fill in
- **WHEN** `.env.example` is copied to `.env` and only the empty required values are filled in
- **THEN** the server starts with every optional section off

#### Scenario: The example matches the declarations
- **WHEN** a variable is declared without being added to `.env.example`, or the reverse
- **THEN** the test suite fails

#### Scenario: Not committed by accident
- **WHEN** a `.env` exists at the repository root and `git status` is run
- **THEN** the file is not listed

### Requirement: Check command
`yarn env:check` SHALL load the settings as a process started from the repository root would, print the file that was read, each section with on or off, each declared variable with its source and its value (masked when secret), and every problem, and SHALL exit with status 0 when the settings are valid and non-zero otherwise. It SHALL start nothing and change nothing.

#### Scenario: Valid settings
- **WHEN** the check command is run with a valid `.env`
- **THEN** it lists the sections and variables and exits with status 0

#### Scenario: Invalid settings
- **WHEN** the check command is run with `PORT=80a` in the file
- **THEN** it reports the problem and exits with a non-zero status, and no server is started

### Requirement: Parts without settings
The admin dashboard and the Obsidian plugin SHALL NOT read environment variables or the settings file, at build time or at run time.

#### Scenario: Dashboard build with a settings file present
- **WHEN** the dashboard is built with and without a `.env` at the repository root
- **THEN** the two builds are identical
