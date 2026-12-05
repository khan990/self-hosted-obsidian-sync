Groups 1 to 5 are the server and must be done in order. Groups 6 (dashboard) and 7 to 8 (engine, plugin, CLI) depend only on the API from groups 1 to 5 and can be done in parallel with each other. Group 9 closes the release.

## 1. Database and accounts (server)

- [ ] 1.1 Add schema versioning with `PRAGMA user_version` to `StoreService` and a version-1 migration that creates `users`, `devices`, `vault_members` and `change_counts` and adds a nullable `user` column to `heads` and `history`
- [ ] 1.2 Add `PasswordService` (async scrypt, `scrypt$N$r$p$salt$hash` format, verify reads stored parameters, dummy verify for unknown users)
- [ ] 1.3 Add `UsersService` with create, find, list, set password, set admin, disable and enable, including name and password validation and the last-administrator rule
- [ ] 1.4 Replace `token` in `ServerOptions` and `ServerConfig` with optional `admin: {user, password}`; update `main.ts` to read `VAULTSYNC_ADMIN_USER` and `VAULTSYNC_ADMIN_PASSWORD` and to log once when `VAULTSYNC_TOKEN` is set
- [ ] 1.5 Implement the bootstrap on start: with no users, require the admin password (12 characters or more), create the administrator and make them owner of every vault without members, in one transaction; exit with an error when the password is missing
- [ ] 1.6 Update the test harness in `test/sync.test.ts` to start servers with a bootstrap administrator, and add tests for first start, first start without a password, and restart with a different password

## 2. Sign-in and device tokens (server)

- [ ] 2.1 Mount `express.json` with a 64 KB limit on `/api` only in `server.ts`, and add `POST` to the allowed cross-origin methods
- [ ] 2.2 Replace `TokenService` with a `DevicesService` that issues tokens (32 random bytes, base64url, stored as SHA-256), resolves a token to `{user, device}`, replaces the token when the same user signs in with the same device name, expires `web` tokens after 12 hours, and revokes
- [ ] 2.3 Add the sign-in throttle (ten failures per username in fifteen minutes, in memory)
- [ ] 2.4 Add `AuthController` with `POST /api/auth/login`, `POST /api/auth/logout` and `GET /api/me`
- [ ] 2.5 Rewrite `BearerGuard` to resolve the token and attach `{user, device}` to the request; add an `AdminGuard`
- [ ] 2.6 Tests: correct sign-in, identical 401 for wrong password and unknown user, 429 after ten failures, same device name replaces the token, sign-out revokes, web token expiry, oversized JSON body answers 413

## 3. Vaults, roles and sync authorisation (server)

- [ ] 3.1 Add `MembershipService` (role of a user in a vault, list a user's vaults with file count, bytes and last change, set and remove with the last-owner rule)
- [ ] 3.2 Add `VaultsController` with `GET /api/vaults` and `POST /api/vaults`; split vault creation out of `StoreService.openVault` so that reading a vault never creates it
- [ ] 3.3 Change `SyncGateway` hello: resolve the token, answer `invalid token` or `no access to vault`, take the device name from the token, and send `role` in `welcome`; add `role?` to `welcome` and `'read-only'` to the reject reasons in `src/core/protocol.ts`
- [ ] 3.4 Reject pushes from readers with `read-only` before any content is stored
- [ ] 3.5 Authorise blob requests per vault and role in `BlobsController` (404 for non-members, 403 for a reader's upload)
- [ ] 3.6 Extend `RoomsService.Client` with user, device id, platform, role, join time and remote address, and add methods to close the connections of a device, of a user, and of a user in one vault
- [ ] 3.7 Close connections on device revocation, user disable and membership removal; apply a role change to `reader` to joined connections
- [ ] 3.8 Update every existing test in `test/sync.test.ts` to sign simulated devices in and create their vaults first, and confirm the whole existing suite passes unchanged in behaviour
- [ ] 3.9 Tests: unknown vault and forbidden vault give the same error, hello does not create a vault, device name in hello is ignored, reader push and reader upload are refused, non-member blob request answers 404, revoked device is disconnected, removed member is disconnected

## 4. Attribution and statistics (server)

- [ ] 4.1 Record the user on `heads` and `history` in `StoreService.push`
- [ ] 4.2 Upsert `change_counts` for an accepted change inside the push transaction, and count a `conflict` reject; do not count a repeated push
- [ ] 4.3 Record `last_seen_at` on join and on disconnect
- [ ] 4.4 Add `StatsService` queries: totals for a range, changes by user and device, by device for one user, by vault for one user
- [ ] 4.5 Tests: counters after accepted pushes, conflict counted for the losing device only, repeated push not counted, counters unchanged by compaction, history rows attributed to two users
- [ ] 4.6 Test the upgrade: build a 0.1-shaped database and blobs by hand, start the server on it, and check epoch, sequence number and heads are unchanged, the administrator owns the vaults, and a device with saved state catches up from its sequence number

## 5. Admin API (server)

- [ ] 5.1 Add `AdminModule` with `GET /api/admin/overview` and `GET /api/admin/clients`
- [ ] 5.2 Add `GET` and `POST /api/admin/users`, `GET` and `PATCH /api/admin/users/:name`, and `DELETE /api/admin/devices/:id`
- [ ] 5.3 Add `GET /api/admin/vaults` and `PUT` and `DELETE /api/admin/vaults/:vault/members/:user`
- [ ] 5.4 Tests: 401 and 403 on admin routes, overview figures after known activity, clients list with one online and one offline device, user create and password reset, last administrator and last owner are refused, no response contains a hash or token

## 6. Dashboard

- [ ] 6.1 Add the dashboard dev dependencies (React, React DOM, React Router, MUI with Emotion, TanStack Query, `@fontsource` packages for Inter, Inter Tight and IBM Plex Mono) and `tsconfig.dashboard.json`; exclude `src/dashboard` from the root `tsconfig.json`; add it to `npm run typecheck`
- [ ] 6.2 Add the dashboard build to `esbuild.config.mjs` (hashed assets and a generated `index.html` in `dist/dashboard`) and the `build:dashboard` script
- [ ] 6.3 Serve `dist/dashboard` at `/admin` with `useStaticAssets` and a `Content-Security-Policy` header, answering 404 when the folder is missing
- [ ] 6.4 Create the MUI theme from the Paper design (palette, typography, flat surfaces, hairline table borders), reading exact values from the Paper file
- [ ] 6.5 Build the API client and the session handling (token in `sessionStorage`, bearer header, sign-in page, return to sign-in on 401, message for non-administrators)
- [ ] 6.6 Build the app shell: sidebar navigation with counts, server status, hash routes for Overview, Clients, Users, Vaults
- [ ] 6.7 Build the Overview page as designed: four figures, range selector with local-midnight "today", connected clients table, changes-by-user bars split by machine, vault list; poll every 5 seconds; empty states
- [ ] 6.8 Build the Users page: list, create dialog, detail with per-machine and per-vault counts, devices with revoke, memberships, reset password, administrator and disabled switches, server errors shown in the form
- [ ] 6.9 Build the Vaults page (list, members, add, change role, remove) and the Clients page (online and offline devices)
- [ ] 6.10 Run the server with seeded data, open `/admin` in a browser, and compare the Overview page with the Paper artboard at 1440 by 900; check sign-in, range switching, user creation, device revocation and member changes by hand

## 7. Engine and shared client

- [ ] 7.1 Add `src/core/api.ts` with `login`, `logout`, `me`, `listVaults` and `createVault` in erasable TypeScript, with typed errors for 401, 404, 409 and 429
- [ ] 7.2 Add `onProgress` to `EngineOptions` and call it while the heads from `welcome` are applied
- [ ] 7.3 Store the role from `welcome`, report it to the host through a new `onRole` callback, and skip the push step when it is `reader`
- [ ] 7.4 Handle a `read-only` reject: keep the local file and do not retry the path until it changes
- [ ] 7.5 Tests: progress reaches the total on a first sync, a reader's local edit is not sent and is not lost, a remote change to a file the reader edited keeps both versions, a 0.1-style hello with a shared token gets `invalid token` and leaves local files untouched

## 8. Plugin and CLI

- [ ] 8.1 Change the plugin settings shape to `{serverUrl, token, user, vault, device, enabled, background}` and add the 0.1 migration (token without user means signed out; keep URL, vault and device as suggestions)
- [ ] 8.2 Build the sign-in modal: fields, debounced `/health` probe, messages for 401, 404 and 429, platform from Obsidian's `Platform`
- [ ] 8.3 Build the vault picker modal: list with role, file count, size and last change, empty state, "Start a new vault from this folder" with name entry and the 409 message
- [ ] 8.4 Add the confirmation for joining a folder that has files and no saved state for the chosen vault
- [ ] 8.5 Build the first-sync progress modal driven by `onProgress`, closable without stopping sync
- [ ] 8.6 Rebuild the settings tab: signed-out and signed-in views, "Switch", today's sent and received counts, "Sign out of this device", read-only marking in settings and status bar
- [ ] 8.7 Style the modals with Obsidian's CSS variables so they follow the user's theme, using the Paper designs "Plugin / 1" to "Plugin / 4" for layout
- [ ] 8.8 Add `login` and `logout` to the CLI, the credentials file with mode 600, `VAULTSYNC_DEVICE_TOKEN`, and the updated usage text; remove `--token` and `VAULTSYNC_TOKEN`
- [ ] 8.9 Build the plugin and check it by hand in Obsidian: sign in from an empty vault, pick a vault, watch the first sync, switch vaults in a folder with notes, sign out, and upgrade from saved 0.1 settings

## 9. Release

- [ ] 9.1 Update the Dockerfile to build and copy the dashboard, build the image and confirm `/admin` loads from the container
- [ ] 9.2 Update README (setup with `VAULTSYNC_ADMIN_PASSWORD`, creating users, signing in from the plugin and the CLI, upgrade steps from 0.1 and rollback) and `ARCHITECTURE.md` (accounts, tokens, membership, counters, dashboard)
- [ ] 9.3 Run `npm run typecheck` and `npm test` with everything passing
- [ ] 9.4 Mark the commits as a breaking change so `npm run release` produces 0.2.0 with the upgrade note in `CHANGELOG.md`
