## ADDED Requirements

### Requirement: Editor sessions
Signing in with `kind: "editor"` SHALL issue a token that stops being accepted 12 hours after it was issued, that may join the user's vaults, read and push according to the user's role like a device token, and that is revoked by sign-out. A user MAY hold any number of editor sessions at once. An editor session SHALL be listed as a connected client while it is connected to a vault and SHALL NOT be listed among the user's devices.

#### Scenario: Two browsers
- **WHEN** a user signs in to the editor from two browsers with the device name `web`
- **THEN** both sessions work at the same time

#### Scenario: Editor session expires
- **WHEN** an editor token is presented 13 hours after sign-in
- **THEN** the server answers 401, and a `hello` with it is answered with `error` and the message `invalid token`

#### Scenario: Attribution
- **WHEN** a note is changed from the editor by the user `mira`
- **THEN** the change is recorded with the user `mira` and the device `web`
