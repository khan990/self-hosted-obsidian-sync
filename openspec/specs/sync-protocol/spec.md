# sync-protocol Specification

## Purpose

The messages devices and the server exchange over the WebSocket at `/ws` to join a vault, push changes and receive the changes of other devices. This is a compatibility surface: released plugins and running servers must keep understanding each other. The message types are defined in `packages/core/src/protocol.ts`.

## Requirements

### Requirement: JSON messages typed by a `t` field
Every WebSocket message SHALL be a JSON object whose `t` field names its type. The server SHALL ignore messages that are not JSON objects or whose type it does not know, and SHALL NOT accept a message larger than 1 MB.

#### Scenario: Unknown message type
- **WHEN** a joined device sends `{"t":"something-else"}`
- **THEN** the server sends no reply and keeps the connection open

#### Scenario: Malformed message
- **WHEN** a device sends text that is not valid JSON
- **THEN** the server ignores it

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

### Requirement: Small files travel inside the messages
A push MAY carry the file's content as base64 in `data` when the content is at most 64 KB. The server SHALL verify that the decoded content matches `hash` before storing it, and SHALL attach the same `data` to the `change` it sends to the other devices.

#### Scenario: Inline content is forwarded
- **WHEN** a device pushes a 1 KB note with `data`
- **THEN** every other device in the vault receives a `change` that includes `data`, and the sender receives the `change` without it

#### Scenario: Inline content does not match its hash
- **WHEN** the decoded `data` is larger than 64 KB or its SHA-256 differs from `hash`
- **THEN** the server replies `reject` with reason `bad-request`

#### Scenario: Content was not uploaded
- **WHEN** a push names a `hash`, carries no `data`, and the server holds no blob with that hash for the vault
- **THEN** the server replies `reject` with reason `missing-blob`

### Requirement: Fan-out of accepted changes
The server SHALL send `change {change}` for every accepted change to every device joined to the vault, the sender included, in ascending `seq` order, and SHALL send the sender its `change` before its `ack`.

#### Scenario: Two devices in one vault
- **WHEN** device A's push is accepted while device B is joined to the same vault
- **THEN** both A and B receive the `change`, and devices joined to other vaults receive nothing

### Requirement: Keepalive
The server SHALL answer `ping` with `pong`. The server SHALL send a WebSocket-level ping to every joined device every 30 seconds and SHALL terminate a connection that sent nothing at all since the previous ping.

#### Scenario: Application ping
- **WHEN** a device sends `{"t":"ping"}`
- **THEN** the server replies `{"t":"pong"}`

#### Scenario: Silent connection
- **WHEN** a joined device sends no message and no pong between two server pings
- **THEN** the server terminates its connection

### Requirement: Path rules
A `path` SHALL be a vault-relative path of 1 to 1024 characters that uses `/` as separator and contains no backslash, no NUL character, no leading `/`, and no empty, `.` or `..` segment. Both the server and the devices SHALL refuse any other path.

#### Scenario: Path tries to leave the vault
- **WHEN** a push names the path `../outside.md`
- **THEN** the server replies `reject` with reason `bad-request`

### Requirement: Older clients fail closed
A client released before device tokens existed SHALL be refused in a way it already understands: its hello, which carries the former shared token, SHALL be answered with `error` and the message `invalid token`.

#### Scenario: Version 0.1 plugin connects to an upgraded server
- **WHEN** a 0.1 plugin sends hello with the former shared token
- **THEN** it receives `error` with the message `invalid token`, reports the status `error` and stops retrying, and none of its local files or saved sync state are changed
