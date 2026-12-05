## ADDED Requirements

### Requirement: Searching note contents
The server SHALL answer `GET /api/vaults/:vault/search?q=<text>` with the current notes of that vault whose text contains the query, compared without regard to case. Only `.md`, `.markdown` and `.txt` files of at most 1 MB that are valid UTF-8 SHALL be searched. Each result SHALL carry the path, the modification time and a snippet of about 80 characters around the first match.

#### Scenario: A match inside a note
- **WHEN** a member searches `tidal` in a vault where one note contains "follows the tidal cycle"
- **THEN** the answer lists that note with a snippet containing the phrase

#### Scenario: Case does not matter
- **WHEN** a member searches `TIDAL`
- **THEN** the same note is found

#### Scenario: Deleted and binary files
- **WHEN** the vault holds a deleted note and an image that both contained the query bytes
- **THEN** neither appears in the results

### Requirement: Members only
The search endpoint SHALL require a valid token and SHALL answer 404 when the caller is not a member of the vault or the vault does not exist. A reader SHALL be able to search.

#### Scenario: Not a member
- **WHEN** a signed-in user searches a vault they are not a member of
- **THEN** the server answers 404

#### Scenario: Reader
- **WHEN** a reader of the vault searches it
- **THEN** the server answers 200 with results

### Requirement: Bounded cost
The query SHALL be 2 to 100 characters, otherwise the server SHALL answer 400. The server SHALL return at most 20 results and SHALL stop a search that has run for 2 seconds, returning what it has found with `truncated: true`.

#### Scenario: One-character query
- **WHEN** `q=a` is requested
- **THEN** the server answers 400

#### Scenario: Many matches
- **WHEN** 300 notes contain the query
- **THEN** the answer holds 20 results and `truncated: true`

### Requirement: Search stores nothing
Searching SHALL NOT create or change anything in the data directory.

#### Scenario: Repeated searches
- **WHEN** a hundred searches are run
- **THEN** the database and the blob folder are unchanged
