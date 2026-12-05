## ADDED Requirements

### Requirement: Editor at /app
The server SHALL serve the web editor at `/app` on the same port as everything else. The editor SHALL load no script, style, font or image from any other origin.

#### Scenario: Opening the editor
- **WHEN** a browser opens `/app/`
- **THEN** the editor loads, or the sign-in page when there is no session

#### Scenario: Server without internet access
- **WHEN** the editor is opened on a network with no route to the internet
- **THEN** it loads completely, fonts and drawing assets included

### Requirement: Sign-in and session
The editor SHALL sign in with a VaultSync username and password, keep its session only for the lifetime of the browser tab, and offer "Sign out", which ends the session on the server. A wrong password, a disabled account and too many attempts SHALL each be reported in words.

#### Scenario: Signing in
- **WHEN** a user enters a correct username and password
- **THEN** the editor opens on the vault they last used in this tab, or on their first vault

#### Scenario: Closing the tab
- **WHEN** the tab is closed and `/app/` is opened in a new one
- **THEN** the sign-in page is shown

#### Scenario: Session expires while editing
- **WHEN** the server stops accepting the session
- **THEN** the editor keeps the unsaved text on screen, says the session has ended and asks the user to sign in again

### Requirement: Vault switcher
The editor SHALL list the vaults the signed-in user is a member of, with the role for each, and SHALL switch to the one chosen. Vaults the user is not a member of SHALL NOT appear.

#### Scenario: Two vaults
- **WHEN** a user who is owner of `research` and reader of `archive-2025` opens the switcher
- **THEN** exactly those two vaults are offered, marked "owner" and "read only"

#### Scenario: No vaults
- **WHEN** a user with no memberships signs in
- **THEN** the editor says they have no vaults yet and offers to create one

### Requirement: File tree
The editor SHALL show the vault's files as a tree: folders before files, each alphabetical; the folder of the open document expanded; a collapsed folder showing how many files it holds; `.md` omitted from names; drawings labelled `draw`; a file that has conflict copies labelled with their number; dot-folders hidden. The open document SHALL be highlighted.

#### Scenario: Opening a document from the tree
- **WHEN** the user clicks a note in the tree
- **THEN** it opens in the editor, is highlighted in the tree, and the address bar names it

#### Scenario: Conflict copy present
- **WHEN** `Reading list.md` and `Reading list (conflict web 20261205-101530).md` both exist
- **THEN** the row for `Reading list` shows "1 conflict"

#### Scenario: File changed by another device
- **WHEN** another device changes a note that is not open
- **THEN** its row shows a dot until the user opens it

### Requirement: Creating, renaming and deleting
In a vault the user can write to, the editor SHALL offer creating a note, creating a drawing, renaming and deleting, and SHALL ask for confirmation before deleting.

#### Scenario: New note
- **WHEN** the user creates the note `Projects/Ideas`
- **THEN** `Projects/Ideas.md` exists in the vault, is open, and appears on other devices

#### Scenario: Name already taken
- **WHEN** the user creates or renames to a path that exists
- **THEN** the editor says the name is taken and changes nothing

#### Scenario: Delete cancelled
- **WHEN** the user chooses delete and then cancels the confirmation
- **THEN** nothing is deleted

### Requirement: Breadcrumb and address
The top bar SHALL show the folders and name of the open document. The open vault and document SHALL be part of the page address, so that reloading, the back button and a copied link return to the same document.

#### Scenario: Reload
- **WHEN** the user reloads the page while a note is open
- **THEN** the same vault and note are open again

#### Scenario: Link to a document the user cannot access
- **WHEN** a link names a vault the signed-in user is not a member of
- **THEN** the editor says the vault is not available and shows the user's own vaults

### Requirement: Quick open
Pressing Ctrl+K or ⌘K, or using the sidebar search field, SHALL open a palette that lists notes and drawings whose name or path matches the typed text, then notes whose content matches, with the match highlighted and a snippet for content matches, then the actions "New note" and "New drawing" for the typed text. Arrow keys SHALL move the selection, Enter SHALL open or create, and Esc SHALL close.

#### Scenario: Match by name
- **WHEN** the user types `tidal`
- **THEN** "Field notes: tidal sync" is listed first with "tidal" highlighted

#### Scenario: Match by content
- **WHEN** a note named "Sync engine design" contains the word "tidal"
- **THEN** it is listed with a snippet around the word

#### Scenario: Creating from the palette
- **WHEN** the user types a name that matches nothing and chooses "New drawing"
- **THEN** a drawing with that name is created and opened

### Requirement: Sync status
The sidebar SHALL show whether the editor is connected and saved, the number of files in the vault, the number of devices connected to the vault, and the signed-in user.

#### Scenario: Connection lost
- **WHEN** the connection to the server drops
- **THEN** the status changes to offline, the open document becomes read-only, and editing resumes when the connection returns

#### Scenario: Everything saved
- **WHEN** the last write has been accepted
- **THEN** the status reads "Synced just now"

### Requirement: Read-only vaults
In a vault where the user is a reader, the editor SHALL show documents without allowing edits and SHALL NOT offer create, rename or delete.

#### Scenario: Reader opens a note
- **WHEN** a reader opens a note
- **THEN** the text cannot be changed and a "Read only" label is shown

### Requirement: Unsaved work is not lost on navigation
The editor SHALL finish saving the open document before opening another one, switching vault or signing out, and SHALL warn before the tab is closed while a save is pending.

#### Scenario: Switching documents quickly
- **WHEN** the user types in a note and immediately opens another
- **THEN** the typed text is saved to the first note

### Requirement: Follows the designs
The editor's layout, colours and typography SHALL follow the Paper designs "Editor / 1 Note", "Editor / 2 Drawing" and "Editor / 3 Quick open", except for the "open beside" hint, which is not shown.

#### Scenario: Comparing with the design
- **WHEN** the note screen is compared with "Editor / 1 Note" at 1440 by 900
- **THEN** the sidebar, top bar and note column match in structure, spacing, colours and fonts
