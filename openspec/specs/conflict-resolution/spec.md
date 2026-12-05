# conflict-resolution Specification

## Purpose

What happens when the same file was changed on two devices before they could sync. The guiding rule is that no content is ever discarded: changes are merged when that is safe, and otherwise both versions are kept. Resolution happens on the device, in `applyRemote` in `packages/core/src/engine.ts`, with the merge in `packages/core/src/merge.ts`.

## Requirements

### Requirement: Text files are merged line by line
When a `.md`, `.markdown` or `.txt` file was changed both locally and on the server, and the base, local and server versions are all valid UTF-8, the engine SHALL perform a line-based three-way merge. When the two sides changed different lines, the merged text SHALL be written and pushed.

#### Scenario: Edits to different lines
- **WHEN** device A changes the first line of a note and device B, while offline, changes the last line
- **THEN** after B reconnects both devices hold a note with both changes and no conflict copy exists

### Requirement: The merge base comes from the server
The engine SHALL download the base version from the server by its hash instead of keeping old contents locally. When the base cannot be obtained, for example because compaction removed it, the merge SHALL be treated as overlapping.

#### Scenario: Base was compacted away
- **WHEN** a merge is needed and the server no longer has the base version
- **THEN** the engine keeps both versions as a conflict copy

### Requirement: Unmergeable changes keep both versions
When both sides changed the same lines, or the file is not a text file, or any version is not valid UTF-8, the engine SHALL write the server's version to the original path and the local version to a conflict copy beside it, and SHALL push the conflict copy so every device receives both.

#### Scenario: Same line edited on two devices
- **WHEN** two devices change the same line of a note while one is offline
- **THEN** every device ends up with the server's version under the original name and the other version under a conflict-copy name

#### Scenario: Binary file changed on two devices
- **WHEN** an image is replaced with different content on two devices
- **THEN** both images exist on every device, one of them as a conflict copy

### Requirement: Conflict copy names
A conflict copy SHALL be named `<name> (conflict <device> <time>)<extension>` in the same folder as the original, where `<device>` is the device name reduced to letters, digits, `-` and `_`, and `<time>` is the UTC time as `YYYYMMDD-HHMMSS`.

#### Scenario: Naming
- **WHEN** the device `laptop` creates a conflict copy of `notes/plan.md` on 5 December 2026 at 10:15:30 UTC
- **THEN** the copy is `notes/plan (conflict laptop 20261205-101530).md`

### Requirement: An edit beats a concurrent delete
When one side deleted a file and the other changed it, the changed version SHALL survive, whichever side made the edit.

#### Scenario: Deleted on the server, edited locally
- **WHEN** a head arrives that deletes a note the device has changed since its base
- **THEN** the device keeps its file and pushes it as a new file

#### Scenario: Deleted locally, edited on the server
- **WHEN** a device deleted a note while offline and the server holds a newer version from another device
- **THEN** the device restores the server's version

#### Scenario: Deleted on one device, untouched elsewhere
- **WHEN** a note is deleted on one device and no other device changed it
- **THEN** it is deleted on every device
