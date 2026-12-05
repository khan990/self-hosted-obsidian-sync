## MODIFIED Requirements

### Requirement: Joining a vault with hello
A device SHALL join a vault by sending `hello {token, vault, device, epoch, since}` as its first message, where `token` is the device token it obtained by signing in. The server SHALL take the device's name from the token and SHALL ignore the `device` field. The server SHALL answer an accepted hello with `welcome {epoch, seq, changes, role}`, where `epoch` identifies the server's copy of the vault, `seq` is its latest sequence number, `changes` are heads in ascending `seq` order and `role` is the user's role in the vault (`owner`, `editor` or `reader`).

#### Scenario: Device is up to date with this server
- **WHEN** a device sends hello with the vault's current `epoch` and a `since` not greater than the vault's `seq`
- **THEN** the welcome contains only the heads whose `seq` is greater than `since`

#### Scenario: Device comes from another epoch
- **WHEN** a device sends hello with a null or different `epoch`, or a `since` greater than the vault's `seq`
- **THEN** the welcome contains every head of the vault

#### Scenario: Vault does not exist
- **WHEN** a device sends hello for a vault name the server has never seen
- **THEN** the server creates nothing, replies `error` with the message `no access to vault` and closes the connection

#### Scenario: Device claims another name
- **WHEN** a device whose token is bound to the name `mira-macbook` sends hello with `device: "tomas-thinkpad"`
- **THEN** the changes it pushes are recorded with the device `mira-macbook`

#### Scenario: Role in the welcome
- **WHEN** a device of a user who is a reader of the vault joins it
- **THEN** the welcome carries `role: "reader"`

### Requirement: Pushing a change
A joined device SHALL propose a change with `push {id, path, parent, hash, size, mtime, data?}`, meaning "replace version `parent` of `path` with version `hash`". A null `hash` SHALL mean the file is deleted and a null `parent` that the device knows no earlier version. The server SHALL answer every well-formed push with exactly one `ack {id, seq}` or `reject {id, reason, head?}` carrying the same `id`. The reject reasons SHALL be `bad-request`, `missing-blob`, `conflict` and `read-only`.

#### Scenario: Accepted push
- **WHEN** a push is accepted
- **THEN** the sender receives `ack` with the sequence number of the resulting head

#### Scenario: Invalid fields
- **WHEN** a push has a non-integer `id`, an invalid `path`, a `hash` or `parent` that is neither null nor 64 lowercase hex characters, or a non-finite `size` or `mtime`
- **THEN** the server replies `reject` with reason `bad-request` and changes nothing

#### Scenario: Conflict
- **WHEN** the current head of the path is neither `hash` nor `parent`
- **THEN** the server replies `reject` with reason `conflict` and the current head

#### Scenario: Reader
- **WHEN** a device whose user is a reader of the vault sends a well-formed push
- **THEN** the server replies `reject` with reason `read-only`, stores no content from the push and changes nothing

## ADDED Requirements

### Requirement: Older clients fail closed
A client released before device tokens existed SHALL be refused in a way it already understands: its hello, which carries the former shared token, SHALL be answered with `error` and the message `invalid token`.

#### Scenario: Version 0.1 plugin connects to an upgraded server
- **WHEN** a 0.1 plugin sends hello with the former shared token
- **THEN** it receives `error` with the message `invalid token`, reports the status `error` and stops retrying, and none of its local files or saved sync state are changed
