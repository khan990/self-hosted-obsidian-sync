## ADDED Requirements

### Requirement: Catch-up progress
While the engine applies the heads it received in `welcome`, it SHALL report to the host how many of them it has finished and how many there are in total.

#### Scenario: First sync of a vault with 864 files
- **WHEN** a device joins a vault for the first time and the welcome carries 864 heads
- **THEN** the host is told the total of 864 and a rising count of finished heads, ending at 864

#### Scenario: Nothing to catch up
- **WHEN** the welcome carries no heads
- **THEN** the engine reports no progress and goes on to its normal status

### Requirement: Read-only vaults
When `welcome` carries the role `reader`, the engine SHALL NOT push or upload anything and SHALL keep applying changes from the server. The engine SHALL NOT delete, overwrite or revert a local edit because the vault is read-only; when the server later changes a file that was edited locally, the engine SHALL handle it as it handles any file changed on both sides. When a push is rejected with reason `read-only`, the engine SHALL NOT retry that path until the path changes again.

#### Scenario: Reader edits a note
- **WHEN** a note is edited on a device that joined as reader
- **THEN** nothing is sent to the server and the edited note stays on that device

#### Scenario: Server changes a note the reader edited
- **WHEN** another device's change arrives for a note that the reader has edited locally
- **THEN** the reader's device ends up with both versions' content, by merge or by a conflict copy, exactly as on a writable vault

#### Scenario: Role changes to reader while connected
- **WHEN** a push is answered with `reject` and reason `read-only`
- **THEN** the engine keeps the local file, does not send that push again, and reports no error status

### Requirement: Role reporting
The engine SHALL tell the host the role it was given in `welcome`.

#### Scenario: Host shows read-only
- **WHEN** the engine joins a vault as reader
- **THEN** the host is told the role `reader` before the status becomes `idle`
