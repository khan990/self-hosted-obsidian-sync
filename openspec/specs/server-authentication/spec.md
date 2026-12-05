# server-authentication Specification

## Purpose

How the server decides who may read and write vaults. A device signs in with a username and password and receives its own token, which identifies one user and one device and can be revoked. What a signed-in user may do in a vault is decided by their membership (see `vault-membership`).

## Requirements

### Requirement: Token on the WebSocket
The server SHALL resolve the `token` of every `hello` message to a user and device, and SHALL NOT let a connection join a vault, push, or receive changes unless the token is valid and its user is a member of the vault.

#### Scenario: Wrong token
- **WHEN** a device sends hello with a token the server did not issue, or one that was revoked
- **THEN** the server replies `error` with the message `invalid token` and closes the connection

#### Scenario: Valid token, not a member
- **WHEN** a device sends hello with a valid token for a vault its user is not a member of
- **THEN** the server replies `error` with the message `no access to vault` and closes the connection

### Requirement: Token on blob requests
The server SHALL require `Authorization: Bearer <token>` on every blob request and SHALL answer 401 when the header is missing or the token is not valid.

#### Scenario: Missing header
- **WHEN** a `PUT` to a blob URL carries no `Authorization` header
- **THEN** the server answers 401 and stores nothing

#### Scenario: Health check needs no token
- **WHEN** `GET /health` is requested without a token
- **THEN** the server answers 200

### Requirement: Vault names
A vault name SHALL consist of 1 to 64 letters, digits, `-` and `_`. The server SHALL refuse any other name, so a name can never address a location outside the vault's own storage.

#### Scenario: Invalid vault name in hello
- **WHEN** a device with a valid token sends hello for the vault `../other`
- **THEN** the server replies `error` with a message that contains "vault" and closes the connection

#### Scenario: Invalid vault name in a blob URL
- **WHEN** an authorised request names the vault `bad.name` in a blob URL
- **THEN** the server answers 404

### Requirement: Signing in
The server SHALL offer `POST /api/auth/login` taking `{username, password, device, platform?}` and SHALL answer a correct username and password of an enabled user with 200 and `{token, user: {name, admin}, device}`. A device name SHALL be 1 to 64 characters. The server SHALL answer an unknown user, a wrong password and a disabled user with the same 401 response.

#### Scenario: Correct credentials
- **WHEN** an enabled user signs in with the right password and the device name `mira-macbook`
- **THEN** the server answers 200 with a token, the user's name and administrator flag, and the device name

#### Scenario: Wrong password and unknown user look the same
- **WHEN** one request names an existing user with a wrong password and another names a user that does not exist
- **THEN** both are answered with 401 and the same body

### Requirement: Device tokens
A token SHALL be at least 32 random bytes, SHALL identify exactly one user and one device, and SHALL be stored by the server only as a hash. Signing in again with a device name the user already has SHALL issue a new token for that device and invalidate its previous one.

#### Scenario: Reinstalled plugin
- **WHEN** a user signs in twice with the device name `mira-macbook`
- **THEN** the user has one device of that name, the second token works and the first is answered with 401

#### Scenario: Database is read by an attacker
- **WHEN** the stored token value for a device is presented as a bearer token
- **THEN** the server answers 401

### Requirement: Revocation
The server SHALL stop accepting a token as soon as it is revoked, by `POST /api/auth/logout` with that token or by an administrator revoking the device, and SHALL close any WebSocket connection that was joined with it.

#### Scenario: Sign out
- **WHEN** a device calls `POST /api/auth/logout` with its token
- **THEN** the server answers 204 and a later request with that token is answered with 401

#### Scenario: Administrator revokes a connected device
- **WHEN** an administrator revokes a device that is connected to a vault
- **THEN** its connection is closed and its next `hello` is answered with `error` and the message `invalid token`

### Requirement: Dashboard sessions expire
A token issued for the dashboard (`kind: "web"`) SHALL stop being accepted 12 hours after it was issued. A device token SHALL NOT expire by time.

#### Scenario: Old dashboard session
- **WHEN** a dashboard token is presented 13 hours after sign-in
- **THEN** the server answers 401

### Requirement: Sign-in throttling
The server SHALL answer sign-in attempts for a username with 429 once ten attempts for that username have failed within fifteen minutes, until that window has passed, whether or not the username exists.

#### Scenario: Eleventh wrong password
- **WHEN** ten sign-ins for `mira` have failed within fifteen minutes and an eleventh is attempted with the correct password
- **THEN** the server answers 429 and issues no token

### Requirement: Who am I
The server SHALL answer `GET /api/me` with the name, administrator flag and device name bound to the presented token.

#### Scenario: Valid token
- **WHEN** a device calls `GET /api/me` with its token
- **THEN** the server answers 200 with that user's name and that device's name
