# server-authentication Specification

## Purpose

How the server decides who may read and write vaults. There is one shared secret token per server; there are no user accounts, and the token grants access to every vault on that server.

## Requirements

### Requirement: One shared token
The server SHALL be started with a secret token and SHALL refuse to start when the `VAULTSYNC_TOKEN` environment variable is shorter than 16 characters.

#### Scenario: Token too short
- **WHEN** the server is started with a 10-character `VAULTSYNC_TOKEN`
- **THEN** it prints an error asking for a secret of at least 16 characters and exits with a non-zero status

### Requirement: Token on the WebSocket
The server SHALL check the `token` of every `hello` message and SHALL NOT let a connection join a vault, push, or receive changes without a matching token.

#### Scenario: Wrong token
- **WHEN** a device sends hello with a token that differs from the server's
- **THEN** the server replies `error` with the message `invalid token` and closes the connection

### Requirement: Token on blob requests
The server SHALL require `Authorization: Bearer <token>` on every blob request and SHALL answer 401 when the header is missing or the token does not match.

#### Scenario: Missing header
- **WHEN** a `PUT` to a blob URL carries no `Authorization` header
- **THEN** the server answers 401 and stores nothing

#### Scenario: Health check needs no token
- **WHEN** `GET /health` is requested without a token
- **THEN** the server answers 200

### Requirement: Constant-time comparison
The server SHALL compare tokens in a way whose duration does not depend on how much of the presented token is correct.

#### Scenario: Tokens of different length
- **WHEN** a presented token is longer or shorter than the server's token
- **THEN** the comparison completes without error and reports no match

### Requirement: Vault names
A vault name SHALL consist of 1 to 64 letters, digits, `-` and `_`. The server SHALL refuse any other name, so a name can never address a location outside the vault's own storage.

#### Scenario: Invalid vault name in hello
- **WHEN** a device with a valid token sends hello for the vault `../other`
- **THEN** the server replies `error` with a message that contains "vault" and closes the connection

#### Scenario: Invalid vault name in a blob URL
- **WHEN** an authorised request names the vault `bad.name` in a blob URL
- **THEN** the server answers 404
