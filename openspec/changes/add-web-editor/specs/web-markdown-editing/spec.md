## ADDED Requirements

### Requirement: Write mode
In Write mode the editor SHALL show the note as editable text in which headings, emphasis, lists, links, wikilinks, code and task items are formatted, with the Markdown markers shown only on the line that holds the cursor. The text being edited SHALL always be exactly the file's content.

#### Scenario: Heading away from the cursor
- **WHEN** the cursor is in a paragraph and the note contains the line `## What we learned`
- **THEN** that line is displayed as a heading without the `##`

#### Scenario: Heading under the cursor
- **WHEN** the cursor moves onto that line
- **THEN** the `##` is shown, dimmed, before the heading text

#### Scenario: What is saved
- **WHEN** a note is opened and saved without any edit
- **THEN** the saved file is byte-for-byte the file that was opened

### Requirement: Read mode
The Write/Read switch SHALL toggle to a rendered view of the note that cannot be edited. Raw HTML in a note SHALL NOT be rendered.

#### Scenario: Switching to Read
- **WHEN** the user chooses Read
- **THEN** the note is shown rendered, with tables, code blocks and task lists formatted

#### Scenario: Script in a note
- **WHEN** a note contains `<script>alert(1)</script>`
- **THEN** no script runs in either mode

### Requirement: Autosave
The editor SHALL save a changed note without being asked, starting no later than 150 ms after the first unsaved change and continuing while typing goes on, with one save in progress at a time.

#### Scenario: Typing reaches another device
- **WHEN** the user types a sentence in the browser
- **THEN** a device running the Obsidian plugin shows the text within a fraction of a second on a local network

#### Scenario: Continuous typing
- **WHEN** the user types without pause for five seconds
- **THEN** other devices receive intermediate versions throughout, not only at the end

### Requirement: Task lists
A task item SHALL be shown as a checkbox, and clicking it SHALL toggle `[ ]` and `[x]` in the file. A completed task SHALL be shown struck through.

#### Scenario: Ticking a task
- **WHEN** the user clicks the checkbox of `- [ ] Redraw the drift chart`
- **THEN** the line becomes `- [x] Redraw the drift chart` and the change is saved

### Requirement: Wikilinks
`[[Name]]` SHALL be shown as a link that opens the note named `Name.md`, preferring the shortest path when several match; `[[Folder/Name]]` SHALL match by path; and `[[Name|label]]` SHALL show the label. A link that matches no note SHALL be shown as unresolved and SHALL offer to create the note.

#### Scenario: Following a link
- **WHEN** the user Ctrl- or ⌘-clicks `[[Sync engine design]]` in Write mode, or clicks it in Read mode
- **THEN** the note "Sync engine design" opens

#### Scenario: Unresolved link
- **WHEN** the user follows `[[Not written yet]]`
- **THEN** the editor offers to create "Not written yet"

### Requirement: Note statistics
Above the title the editor SHALL show when the note was last edited, as a relative time, and its word count.

#### Scenario: Statistics line
- **WHEN** a 1,204-word note last changed two minutes ago is open
- **THEN** the line reads "Edited 2 minutes ago · 1,204 words"

### Requirement: Remote edits appear in place
When another device changes the open note, the editor SHALL apply the change by replacing only the part of the text that differs, keeping the cursor and scroll position, and SHALL merge it with unsaved local text as the remote vault client specifies.

#### Scenario: Change far from the cursor
- **WHEN** another device edits the first paragraph while the user's cursor is in the last
- **THEN** the first paragraph updates and the cursor does not move

#### Scenario: Both typing in different paragraphs
- **WHEN** the user and another device type in different paragraphs at the same time
- **THEN** both sets of changes are present in the browser and on the other device, and no conflict copy is created

### Requirement: Showing who edited
For ten seconds after another device changes the open note, the top bar SHALL show "<device> is editing" and a marker labelled with the device name SHALL be drawn at the end of the text that device changed. The marker SHALL disappear at the user's next keystroke.

#### Scenario: Edit from a phone
- **WHEN** the device `mira-iphone` changes the open note
- **THEN** the top bar shows "mira-iphone is editing" and a marker labelled `mira-iphone` appears where the change ended

#### Scenario: Quiet again
- **WHEN** ten seconds pass without another remote change
- **THEN** the top-bar text and the marker are gone

### Requirement: Images in notes
An image embed or Markdown image that refers to a file in the vault SHALL be displayed. Files other than images and drawings SHALL be shown as a named link.

#### Scenario: Embedded image
- **WHEN** a note contains `![[Attachments/chart.png]]`
- **THEN** the image is displayed in both modes
