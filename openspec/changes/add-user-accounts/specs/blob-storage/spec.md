## MODIFIED Requirements

### Requirement: Cross-origin access
The server SHALL allow cross-origin requests from any origin with the `Authorization` and `Content-Type` headers and the methods `GET`, `HEAD`, `PUT`, `POST` and `OPTIONS`, because the Obsidian plugin calls the blob endpoints and the sign-in and vault endpoints from the app's own origin.

#### Scenario: Preflight
- **WHEN** an `OPTIONS` preflight for a blob URL arrives from `app://obsidian.md`
- **THEN** the server answers 204 with `Access-Control-Allow-Origin: *` and allows the `Authorization` header

#### Scenario: Preflight for sign-in
- **WHEN** an `OPTIONS` preflight for `POST /api/auth/login` with the `Content-Type` header arrives from `app://obsidian.md`
- **THEN** the server answers 204 and allows the `POST` method and the `Content-Type` header

## ADDED Requirements

### Requirement: Blob requests are authorised per vault
The server SHALL serve a blob request only when the token's user is a member of the vault in the URL, answering 404 otherwise, and SHALL accept an upload only from an owner or editor, answering 403 to a reader.

#### Scenario: Member downloads
- **WHEN** a reader of a vault sends `GET` for a blob the vault holds
- **THEN** the server answers 200 with the content

#### Scenario: Non-member
- **WHEN** a signed-in user who is not a member of the vault sends `GET`, `HEAD` or `PUT` for one of its blob URLs
- **THEN** the server answers 404 and stores nothing

#### Scenario: Reader uploads
- **WHEN** a reader of a vault sends `PUT` to one of its blob URLs
- **THEN** the server answers 403 and stores nothing
