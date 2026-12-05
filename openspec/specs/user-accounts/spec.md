# user-accounts Specification

## Purpose

Who can use the server. Every person has an account with a user name and a password; accounts are created and managed only by administrators, and the first administrator is created when the server starts without any users.

## Requirements

### Requirement: User records
The server SHALL keep a record for every user with a unique name, a password hash, an administrator flag and a disabled flag. A user name SHALL consist of 1 to 32 lowercase letters, digits, `-` and `_`, and names SHALL be compared after lowercasing.

#### Scenario: Name differs only in case
- **WHEN** an administrator creates the user `Mira` while a user `mira` exists
- **THEN** the server answers 409 and creates nothing

#### Scenario: Invalid name
- **WHEN** an administrator creates a user named `mira k`
- **THEN** the server answers 400 and creates nothing

### Requirement: Passwords are stored as salted hashes
The server SHALL store a password only as a salted scrypt hash together with the parameters used, and SHALL refuse a password shorter than 8 characters. The server SHALL NOT log a password or return a password hash from any endpoint.

#### Scenario: Password too short
- **WHEN** an administrator creates a user with the password `abc123`
- **THEN** the server answers 400 and creates nothing

#### Scenario: Two users with the same password
- **WHEN** two users are created with the same password
- **THEN** their stored hashes differ

### Requirement: Bootstrap administrator
When the server starts with no users, it SHALL create an administrator named by `VAULTSYNC_ADMIN_USER` (default `admin`) with the password from `VAULTSYNC_ADMIN_PASSWORD`, and SHALL refuse to start when that password is missing or shorter than 12 characters. When users already exist, the server SHALL ignore both variables.

#### Scenario: First start
- **WHEN** the server starts on an empty data directory with `VAULTSYNC_ADMIN_PASSWORD` set to a 16-character value
- **THEN** a user `admin` with the administrator flag exists and can sign in with that password

#### Scenario: First start without a password
- **WHEN** the server starts on an empty data directory without `VAULTSYNC_ADMIN_PASSWORD`
- **THEN** it prints an error naming the variable and exits with a non-zero status

#### Scenario: Later start with a different password in the environment
- **WHEN** the server restarts with users present and a different `VAULTSYNC_ADMIN_PASSWORD`
- **THEN** the administrator's existing password still works and the new value does not

### Requirement: Only administrators manage accounts
The server SHALL let only administrators create users, reset a user's password, change the administrator flag and disable or enable a user. The server SHALL offer no way to create an account without being signed in as an administrator.

#### Scenario: Non-administrator tries to create a user
- **WHEN** a signed-in user without the administrator flag calls the create-user endpoint
- **THEN** the server answers 403 and creates nothing

#### Scenario: Anonymous request
- **WHEN** the create-user endpoint is called without a token
- **THEN** the server answers 401

### Requirement: Disabling a user
Disabling a user SHALL invalidate all of that user's tokens, close their open connections and prevent sign-in, while keeping the user record so that earlier changes stay attributed. The server SHALL refuse to disable or remove the administrator flag from the last enabled administrator.

#### Scenario: Disabled user is connected
- **WHEN** an administrator disables a user who has a device connected to a vault
- **THEN** that connection is closed and the device's next `hello` is answered with `error` and the message `invalid token`

#### Scenario: Last administrator
- **WHEN** the only enabled administrator is asked to be disabled
- **THEN** the server answers 409 and changes nothing
