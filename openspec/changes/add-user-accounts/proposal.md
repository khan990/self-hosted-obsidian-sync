## Why

One shared `VAULTSYNC_TOKEN` gives every holder every vault, so the server cannot say who changed what, cannot limit a person to their own vaults, and cannot cut off one lost device without re-keying everyone. Setting up a new device also means copying a secret and typing a vault name by hand. User accounts fix both: the server learns who is connected, and the plugin can sign in and offer the vaults that user may sync.

## What Changes

- **BREAKING** The shared token is removed. `VAULTSYNC_TOKEN` no longer grants access; released plugins and CLI clients stop syncing against an upgraded server until they sign in. This is a deliberate decision by the project owner, released as 0.2.0, with the migration described in `design.md`.
- User accounts with a username and password. Only administrators create accounts; there is no self-registration.
- Signing in from a device returns a device token that the server can revoke. The password is never stored on a device.
- Vault membership with a role per user (owner, editor, reader). A device can only join, read and write vaults its user is a member of.
- **BREAKING** A vault is no longer created by the first `hello` that names it. Vaults are created explicitly through the API.
- Every accepted change records the user as well as the device, and the server keeps change and conflict counts per user, device and vault that survive history compaction.
- An admin API for connected clients, change statistics per user and per machine, vaults, users, devices and memberships.
- An admin dashboard at `/admin`, built with React, MUI and TanStack Query, following the Paper design "Dashboard / Overview".
- The Obsidian plugin replaces the token and vault text fields with a guided flow: sign in, choose a vault from the list the server returns, first sync with progress, then a connected settings view. It follows the Paper designs "Plugin / 1" to "Plugin / 4".
- The headless client gains a `login` command and reads a saved device token instead of the shared token.

## Capabilities

### New Capabilities
- `user-accounts`: user records, password rules and storage, the bootstrap administrator, and administrator-only account management.
- `vault-membership`: explicit vault creation, roles per user and vault, what each role may do, and the list of vaults a user can sync.
- `change-statistics`: per-user attribution counters for changes and conflicts, and what the server knows about each connected client.
- `admin-api`: the administrator-only HTTP API behind the dashboard.
- `admin-dashboard`: the web dashboard served at `/admin`, its build, and what each page shows.

### Modified Capabilities
- `server-authentication`: the shared-token requirements are removed and replaced by sign-in, device tokens, revocation and sign-in throttling.
- `sync-protocol`: `hello` carries a device token and no longer creates vaults; `welcome` reports the role; a `read-only` reject reason is added.
- `version-store`: heads and history record the user who pushed.
- `blob-storage`: blob requests are authorised per vault and role; cross-origin rules cover the new API methods.
- `server-runtime`: configuration drops the token and gains the bootstrap administrator; the server serves the API and the dashboard on the same port; the Docker image includes the dashboard.
- `client-sync-engine`: the engine reports catch-up progress and does not push in a read-only vault.
- `obsidian-plugin`: settings and connection checks change from token and vault fields to the sign-in flow.
- `headless-client`: command-line options change from a shared token to `login` and a saved device token.

## Impact

- **Server** (`src/server`): `AuthModule` is rewritten; new `UsersModule`, `VaultsModule`, `StatsModule`, `AdminModule`; `StoreService` gains tables and two columns; `SyncGateway`, `RoomsService` and `BlobsController` use the authenticated user; `server.ts` mounts a JSON body parser for `/api` and static files for `/admin`.
- **Shared core** (`src/core`): `protocol.ts` gains optional fields; a small `api.ts` HTTP client shared by plugin and CLI; `engine.ts` gains progress reporting and read-only mode.
- **Plugin** (`src/plugin`): new modals for the sign-in flow; settings shape changes, with a migration that clears the old shared token.
- **CLI** (`src/cli`): `login` subcommand and credentials file.
- **Dashboard** (`src/dashboard`, new): React application bundled by esbuild to `dist/dashboard`.
- **Data directory**: `vaultsync.db` gains tables `users`, `devices`, `vault_members`, `change_counts` and a nullable `user` column on `heads` and `history`. The change is additive, so an older server can still open the database.
- **Dependencies**: `react`, `react-dom`, `react-router-dom`, `@mui/material`, `@emotion/react`, `@emotion/styled`, `@tanstack/react-query`, `@fontsource` font packages (all dev dependencies, bundled into the dashboard). No new server runtime dependency.
- **Docs and release**: README, `ARCHITECTURE.md`, Dockerfile, version 0.2.0 with upgrade notes.
