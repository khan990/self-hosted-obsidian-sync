## ADDED Requirements

### Requirement: Drawings open in a canvas
A file whose name ends in `.excalidraw.md` and that parses as an Excalidraw drawing SHALL open in a drawing canvas with tools for selection, rectangle, diamond, ellipse, arrow, line, freehand, text and eraser, style options for the selected shape, and zoom.

#### Scenario: Opening a drawing
- **WHEN** the user opens `Architecture.excalidraw.md`
- **THEN** its shapes, arrows and text are shown on the canvas where they were drawn

#### Scenario: Draw and View
- **WHEN** the user switches from Draw to View
- **THEN** the drawing can be panned and zoomed and cannot be changed

### Requirement: Compatible with Obsidian's Excalidraw plugin
The editor SHALL read drawings saved by the Obsidian Excalidraw plugin in both its plain and its compressed encoding, and SHALL save in the encoding the file already uses. A drawing saved by the editor SHALL open in the Obsidian Excalidraw plugin with the same elements.

#### Scenario: Compressed file from Obsidian
- **WHEN** a drawing saved by Obsidian with compression is opened
- **THEN** all its elements are shown

#### Scenario: Round trip
- **WHEN** a drawing from Obsidian is opened in the editor, a rectangle is added, and the file is opened in Obsidian again
- **THEN** Obsidian shows the original elements and the new rectangle

### Requirement: Only the drawing is rewritten
When saving, the editor SHALL change only the drawing data and the list of text elements in the file, and SHALL leave the front matter and every other part of the file exactly as it was.

#### Scenario: Unknown section
- **WHEN** a drawing file contains a section the editor does not understand, such as embedded files
- **THEN** that section is identical after the editor saves

#### Scenario: Opened and not changed
- **WHEN** a drawing is opened and closed without any edit
- **THEN** the file is not written at all

### Requirement: Unreadable drawings are left alone
A `.excalidraw.md` file that does not parse SHALL open as plain Markdown with a notice, and SHALL NOT be saved as a drawing.

#### Scenario: Damaged drawing data
- **WHEN** the drawing block of a file cannot be decoded
- **THEN** the file opens in the note editor with a notice that it could not be shown as a drawing, and its content is unchanged

### Requirement: Drawings save automatically
Changes to a drawing SHALL be saved in the same way as changes to a note. The top bar SHALL show that the drawing is saved and that it opens in Obsidian as `.excalidraw.md`.

#### Scenario: Shape added
- **WHEN** the user draws a rectangle
- **THEN** the top bar returns to "Saved" within a second and another device receives the changed file

### Requirement: Concurrent changes keep both drawings
When a drawing was changed on another device since the editor loaded it and the editor has unsaved changes, the editor's version SHALL be kept as a conflict copy and the other device's version SHALL be shown under the original name.

#### Scenario: Two devices draw at once
- **WHEN** the browser and Obsidian both change the same drawing before either sees the other's change
- **THEN** both drawings exist, one of them as a conflict copy, and the tree shows the conflict

### Requirement: New drawings
"New drawing" SHALL create `<name>.excalidraw.md` with an empty drawing in the compressed encoding and open it on the canvas.

#### Scenario: Created from quick open
- **WHEN** the user creates the drawing `Sketch`
- **THEN** `Sketch.excalidraw.md` exists, opens empty on the canvas, and opens in Obsidian as an empty drawing

### Requirement: Drawing previews in notes
A note embed that refers to a drawing, `![[Name.excalidraw]]` with or without the `.md` suffix, SHALL be shown as a picture of the drawing with its file name and an "Open drawing" link, and SHALL update when the drawing changes.

#### Scenario: Embedded drawing
- **WHEN** a note contains `![[Architecture.excalidraw]]`
- **THEN** the note shows a picture of the drawing and "Open drawing" opens it on the canvas

#### Scenario: Drawing edited elsewhere
- **WHEN** the embedded drawing is changed on another device
- **THEN** the picture in the open note updates without a reload

### Requirement: Element count
The drawing view SHALL show how many elements the drawing contains.

#### Scenario: Seven shapes
- **WHEN** a drawing with seven elements is open
- **THEN** the footer reads "7 elements"
