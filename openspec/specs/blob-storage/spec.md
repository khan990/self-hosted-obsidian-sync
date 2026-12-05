# blob-storage Specification

## Purpose

Storage and HTTP transfer of file contents ("blobs"). Each distinct content is stored once per vault, as the file `blobs/<vault>/<first two hex characters>/<hash>` in the data directory. Devices use the HTTP endpoints for files over 64 KB, for catching up after being offline, and for fetching the base version of a merge.

## Requirements

### Requirement: Blob endpoints
The server SHALL offer `HEAD`, `GET` and `PUT` on `/v/<vault>/blob/<hash>`, where `<hash>` is 64 lowercase hex characters. Contents are opaque bytes, so the server stores files in plain form and without interpreting them.

#### Scenario: Upload then download
- **WHEN** an authorised device `PUT`s content to the URL of its SHA-256 and then `GET`s the same URL
- **THEN** the upload answers 201 and the download answers 200 with exactly the same bytes, `Content-Type: application/octet-stream` and the correct `Content-Length`

#### Scenario: Checking whether the server has a blob
- **WHEN** an authorised device sends `HEAD` for a stored blob
- **THEN** the server answers 200 with the blob's size in `Content-Length` and no body

#### Scenario: Unknown blob
- **WHEN** an authorised `GET` or `HEAD` names a hash the vault does not hold
- **THEN** the server answers 404

#### Scenario: Malformed hash
- **WHEN** an authorised request names a hash that is not 64 lowercase hex characters
- **THEN** the server answers 404 and reads nothing from disk

### Requirement: Uploads are verified
The server SHALL compute the SHA-256 of an uploaded body and SHALL store it only when it equals the hash in the URL.

#### Scenario: Body does not match the hash
- **WHEN** a `PUT` body's SHA-256 differs from the hash in the URL
- **THEN** the server answers 400 and stores nothing

#### Scenario: Content type is not interpreted
- **WHEN** an upload declares `Content-Type: application/json`
- **THEN** the body is still stored byte for byte

### Requirement: Upload size limit
The server SHALL refuse an upload larger than its blob size limit, 200 MB by default, with status 413, and SHALL NOT keep reading the rest of the body.

#### Scenario: Oversized upload
- **WHEN** an upload exceeds the limit
- **THEN** the server answers 413 and no blob is stored

### Requirement: Blobs appear atomically
A blob SHALL be written to a temporary file, flushed, and renamed into place, so that a blob that exists is always complete.

#### Scenario: Crash during an upload
- **WHEN** the server stops while a blob is being written
- **THEN** no file exists under the blob's final name

### Requirement: Blobs are kept per vault
Blobs SHALL be stored separately for each vault, and a blob uploaded to one vault SHALL NOT be readable through another vault's URL.

#### Scenario: Same content in two vaults
- **WHEN** a blob is uploaded to vault `a` and requested from vault `b`
- **THEN** the server answers 404

### Requirement: Cross-origin access
The server SHALL allow cross-origin requests from any origin with the `Authorization` and `Content-Type` headers and the methods `GET`, `HEAD`, `PUT` and `OPTIONS`, because the Obsidian plugin calls it from the app's own origin.

#### Scenario: Preflight
- **WHEN** an `OPTIONS` preflight for a blob URL arrives from `app://obsidian.md`
- **THEN** the server answers 204 with `Access-Control-Allow-Origin: *` and allows the `Authorization` header
