## Context

The server is a NestJS application (`src/server`) with modules for sync (`/ws`), blobs, compaction and health. Authentication is one class, `TokenService`, that compares a presented string with the configured `VAULTSYNC_TOKEN`; `BearerGuard` uses it for blob requests and `SyncGateway` for `hello`. `RoomsService` tracks connected sockets with a self-reported `device` string. `StoreService` owns the SQLite database (`vaults`, `heads`, `history`). A vault comes into existence when any `hello` names it. The plugin and CLI are configured by typing the server URL, token and vault name.

Constraints from the project:

- The wire protocol and the data directory are compatibility surfaces and need a migration plan.
- Data safety comes first: no change may make sync discard content.
- `src/core`, `src/plugin` and `src/cli` run from TypeScript source and may use only erasable syntax. Only `src/server` is compiled.
- Sync behaviour is verified end to end in `test/sync.test.ts` through `createSyncServer`.

The project owner has decided: the shared token is removed with no legacy path; only administrators create users; the dashboard uses React, MUI and TanStack Query. The visual design is in the Paper file "obsidian sync server".

## Goals / Non-Goals

**Goals:**

- Identify every connection and every accepted change by user and device.
- Limit each user to the vaults they are a member of, with a role.
- Let a device be cut off without affecting any other device.
- Let a new device be set up with a username and password and a pick from a list.
- Give administrators a dashboard for connected clients, change statistics and vaults.
- Keep the upgrade safe: no vault data is touched, and old clients fail closed with a clear error.

**Non-Goals:**

- Self-registration, password reset by email, single sign-on or two-factor authentication.
- Users changing their own password (an administrator resets it in this release).
- Vault owners managing members themselves; membership is managed by administrators in this release.
- End-to-end encryption of vault contents.
- A version-history browser. The plugin's "View version history" link from the Paper design is left out.
- Reporting whether a client-side merge needed manual review. The server counts rejected pushes only.
- Live push of dashboard data over WebSocket; the dashboard polls.

## Decisions

### D1. Device tokens are opaque random strings stored as hashes

Sign-in returns 32 random bytes as base64url. The server stores only the SHA-256 of the token in `devices.token_hash` and looks a presented token up by its hash. Because the token is high-entropy and the lookup key is its hash, no constant-time comparison is needed and a stolen database does not yield usable tokens.

*Alternative considered:* JWTs. Rejected because revocation would need a server-side list anyway, and it adds a signing key to manage for no benefit on a single server.

### D2. Passwords are hashed with scrypt from `node:crypto`

Format: `scrypt$<N>$<r>$<p>$<salt b64>$<hash b64>` with N=32768, r=8, p=1, a 16-byte salt and a 64-byte key, computed with the asynchronous API so the event loop is not blocked. Verification reads the parameters from the stored string, so they can be raised later. No native dependency is added, which keeps the Docker image simple.

*Alternative considered:* argon2 via an npm package. Rejected for the native build dependency.

### D3. One row per device; signing in again from the same device replaces its token

`devices (id, user, name, platform, kind, token_hash, created_at, last_seen_at, expires_at, revoked_at)` with `(user, name)` unique among rows of kind `device`. Signing in with a device name the user already has issues a new token on the same row and invalidates the old one. This keeps the dashboard's device list free of duplicates when a user reinstalls the plugin.

Dashboard sessions use the same table with `kind = 'web'`, expire after 12 hours, and are not listed as devices or clients.

### D4. The device name comes from the token, not from `hello`

`hello` keeps its shape `{token, vault, device, epoch, since}` so the message parser and old clients' messages still parse. The server ignores `hello.device` and uses the name bound to the token. A device therefore cannot attribute changes to another device.

### D5. Roles are enforced on the server; the engine cooperates but is not trusted

- `owner` and `editor` may push and upload blobs.
- `reader` may join, receive changes and download blobs. A push from a reader is answered with `reject {reason: 'read-only'}` and a blob upload with 403.
- `welcome` gains an optional `role` field. When it is `reader`, the engine does not push at all. Local edits stay on disk and are handled by the existing "apply a server head" path when the same file changes remotely, which keeps both versions. No local content is discarded.
- An engine that receives `read-only` for a push stops retrying that path until it changes again.

*Alternative considered:* leaving the reader role out of this release. Kept because the vault picker design shows it and the server-side rule is small.

### D6. Vaults are created explicitly

`hello` for an unknown vault, or for a vault the user is not a member of, is answered with `error` and the same message (`no access to vault`), so the response does not reveal which vault names exist. `POST /api/vaults` creates a vault with the caller as owner. Any signed-in user may create a vault; this is what the plugin's "Start a new vault from this folder" uses.

### D7. Bootstrap administrator from the environment

On start, when the `users` table is empty, the server requires `VAULTSYNC_ADMIN_PASSWORD` (at least 12 characters) and creates the administrator named by `VAULTSYNC_ADMIN_USER` (default `admin`). In the same transaction every existing vault without members gets that administrator as owner. When users already exist the two variables are ignored. A set `VAULTSYNC_TOKEN` is ignored and logged once as no longer used. `createSyncServer` takes the same values as `options.admin`.

*Alternative considered:* a setup page in the dashboard that creates the first administrator. Rejected because an unconfigured server on a public address would be claimable by whoever reaches it first.

### D8. Counters are bucketed by hour and kept apart from history

`change_counts (hour, vault, user, device_id, changes, conflicts)` with `hour = floor(ms / 3 600 000)`, primary key on the first four columns, upserted in the same transaction as the push it counts. Compaction never touches it. Hour buckets let the dashboard draw "today" in the viewer's own time zone; day buckets in UTC would not.

A conflict is counted when a push is rejected with reason `conflict`. A retry that is a no-op (hash already current) counts as neither.

### D9. Additive schema migration with `PRAGMA user_version`

Version 1 adds the four tables and `ALTER TABLE heads ADD COLUMN user TEXT` and the same for `history`. Existing rows keep a null user, shown as "unknown". The existing `device` text columns stay as they are. Because every addition is a new table or a nullable column, a 0.1 server can still open the database, which is the rollback path.

### D10. HTTP API shape

JSON over the same port, under `/api`. `express.json` (64 KB limit) is mounted on `/api` only, so blob uploads keep streaming.

| Method and path | Who | Purpose |
|---|---|---|
| `POST /api/auth/login` | anyone | `{username, password, device, platform?, kind?}` → `{token, user: {name, admin}, device}` |
| `POST /api/auth/logout` | signed in | revokes the presented token |
| `GET /api/me` | signed in | `{name, admin, device}` |
| `GET /api/vaults` | signed in | the caller's vaults with role, file count, bytes, last change time |
| `POST /api/vaults` | signed in | `{name}` → creates a vault owned by the caller |
| `GET /api/admin/overview?from&to` | admin | headline figures and changes by user and device |
| `GET /api/admin/clients` | admin | connected clients and known offline devices |
| `GET /api/admin/users`, `POST /api/admin/users` | admin | list and create |
| `GET /api/admin/users/:name?from&to`, `PATCH /api/admin/users/:name` | admin | detail with per-device counts; reset password, set admin, disable |
| `DELETE /api/admin/devices/:id` | admin | revoke a device |
| `GET /api/admin/vaults` | admin | all vaults with size, members and live client count |
| `PUT` and `DELETE /api/admin/vaults/:vault/members/:user` | admin | set or remove a membership |

Users are disabled, not deleted, so attribution in history and counters keeps pointing at a real row. Disabling a user revokes all their tokens and closes their open connections. Revoking a device closes its connection.

### D11. Sign-in throttling in memory

Ten failed sign-ins for one username within fifteen minutes cause further attempts for that username to be answered with 429 until the window passes. The state is an in-memory map; a restart clears it. An unknown username and a wrong password produce the same 401 response and take the same time (a dummy scrypt runs for unknown users).

### D12. Dashboard build and serving

- Source in `src/dashboard` (TypeScript and JSX), with its own `tsconfig.dashboard.json` (`jsx: react-jsx`, DOM libs). The root `tsconfig.json` excludes it.
- `esbuild.config.mjs` gains a second build: bundle `src/dashboard/main.tsx` to `dist/dashboard/assets/`, minified, with content-hashed file names, and write `dist/dashboard/index.html`. Fonts (Inter, Inter Tight, IBM Plex Mono) come from `@fontsource` packages and are bundled, because a self-hosted server may have no internet access.
- Nest serves it with `app.useStaticAssets(dashboardDir, { prefix: '/admin' })`, which needs no new dependency. The dashboard uses hash routing (`/admin/#/users`), so no server-side fallback route is needed.
- Server state lives in TanStack Query. Overview and clients queries use `refetchInterval: 5000`; the rest refetch on focus. The device token is kept in `sessionStorage` and sent as a bearer header; a 401 from any query clears it and shows the sign-in page.
- One MUI theme carries the Paper design: palette (bone `#F4F1EA`, limestone `#FBFAF6`, slate `#23282B`, weathered slate `#667073`, sediment `#DDD8CC`, oxidized copper `#2F7F73`, raw copper `#B5652F`), typography, flat `Paper`, hairline `TableCell` borders. Bars are styled boxes; no chart library.

*Alternative considered:* an httpOnly cookie session for the dashboard. Rejected for this release because it needs CSRF protection and a second authentication path; the dashboard is served from the server's own origin with no third-party scripts.

### D13. Plugin and CLI share one small API client

`src/core/api.ts` wraps `fetch` for `login`, `logout`, `me`, `listVaults` and `createVault`, in erasable TypeScript. The plugin and the CLI both use it, and the tests use it to sign simulated devices in.

Plugin flow:

1. **Sign in** modal: server URL (probed with `GET /health` as the user types), username, password, device name. Platform comes from Obsidian's `Platform` flags.
2. **Choose vault** modal: `GET /api/vaults`, a radio list with role, and "Start a new vault from this folder".
3. Before joining, when the folder contains files and has no saved sync state for the chosen vault, a confirmation explains that the folder's files will be merged with the vault. The engine's existing first-sync path does the merge. An upgrading user whose saved state matches the vault's epoch is not asked.
4. **First sync** modal: progress from the engine's new `onProgress` callback; closing it leaves sync running.
5. **Settings tab**: status, account, vault with "Switch", device name, today's sent and received counts (counted locally by the plugin from engine events), "Sign out of this device".

Settings become `{serverUrl, token, user, vault, device, enabled, background}`. On load, settings saved by 0.1 (a token with no `user`) are treated as signed out: the token is cleared and the status bar asks the user to sign in. Vault files and sync state are not touched.

### D14. Engine additions

- `onProgress?: (done: number, total: number) => void`, called while the heads from `welcome` are applied.
- The role from `welcome` is stored; with `reader` the engine skips its push step.
- The existing rule "an `error` mentioning auth, token or vault stops the engine" already covers a revoked token, because the server's messages are `invalid token` and `no access to vault`.

## Risks / Trade-offs

- [Every 0.1 client stops syncing after the server upgrade] → It fails closed: `hello` gets `error: invalid token` and the engine stops with status `error`. Local files and sync state stay intact, and after signing in the engine resumes from its saved sequence number. Upgrade notes in the README and CHANGELOG say to upgrade the server first, then the plugins.
- [A 0.2 plugin pointed at a 0.1 server] → `POST /api/auth/login` answers 404; the sign-in modal shows "This server is older than the plugin. Upgrade the server to 0.2."
- [The dashboard token in `sessionStorage` is readable by script on the server's origin] → The origin serves only the bundled dashboard, with a `Content-Security-Policy` that allows no external script sources; web tokens expire after 12 hours.
- [In-memory throttling resets on restart and is per process] → Acceptable for a single self-hosted process; scrypt cost bounds the guess rate regardless.
- [A reader edits a note locally and expects it to sync] → The plugin's settings tab and status bar say "read only" for such a vault; the edit stays on that device and is never deleted by sync.
- [MUI and Emotion add roughly 100 KB gzipped to the dashboard] → Accepted; it is an admin page loaded by a few people, and it is not part of the plugin bundle.
- [Counting in the push transaction adds one upsert per accepted change] → A single indexed upsert in a transaction that already does three writes; no measurable effect expected, and the end-to-end tests cover the hot path.

## Migration Plan

1. Stop the 0.1 server. Copy the data directory as a backup.
2. Start 0.2 with `VAULTSYNC_ADMIN_PASSWORD` set (and optionally `VAULTSYNC_ADMIN_USER`). The server migrates the database, creates the administrator and makes them owner of every existing vault. Remove `VAULTSYNC_TOKEN` from the environment.
3. Open `/admin`, sign in, create a user for each person and add each to their vaults.
4. Upgrade each plugin and CLI client and sign in. Sync resumes from the saved state.

**Rollback:** stop 0.2 and start 0.1 with the old `VAULTSYNC_TOKEN` on the same data directory. The added tables and columns are ignored by 0.1. Changes pushed while 0.2 was running stay in the vault; their `user` value is ignored. Clients must be downgraded as well.

## Open Questions

- None that block implementation. Self-service password change and owner-managed membership are the first follow-ups and are listed as non-goals above.
