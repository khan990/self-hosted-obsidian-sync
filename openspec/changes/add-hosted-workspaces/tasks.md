This change depends on `add-user-accounts` being applied first. Groups 1 and 2 are the server and go in order. Group 3 (Compose) needs nothing from groups 1 and 2 to be written, but group 4 (the trial) needs all three. Group 5 closes the change.

## 1. Server: configuration and module

- [x] 1.1 Confirm `add-user-accounts` is applied (the `devices` table with `kind` and `expires_at`, `DevicesService`, the sign-in throttle and `POST /api/auth/login` exist); stop and report if it is not
- [x] 1.2 Add `workspaceOrigin?: string` to `ServerOptions` and `ServerConfig`; declare an optional `workspaces` section in `packages/core/src/settings.ts` with `VAULTSYNC_WORKSPACE_ORIGIN` as its switch and only variable, validated as an `https://` origin or `http://localhost[:port]`; read it in `main.ts` with `readSection` and pass the origin on only when the section is on, so an invalid value stops the start with the settings report
- [x] 1.3 Add `WorkspaceModule` under `packages/server/src/workspace/` and register it in `AppModule.forRoot` only when `workspaceOrigin` is set
- [x] 1.4 Extend `DevicesService` to issue and resolve tokens of kind `workspace` with a 7-day expiry, excluded from device and client listings like `web` tokens
- [x] 1.5 Tests: workspace paths answer 404 when no origin is configured; the server refuses to start with an `http://` non-localhost origin

## 2. Server: session, verification and sign-in page

- [x] 2.1 Mount a JSON body parser (64 KB) for `/_vaultsync/session` in `server.ts`, alongside the `/api` one
- [x] 2.2 Add `WorkspaceSessionController`: `POST /_vaultsync/session` (shared credential check and throttle, sets the `HttpOnly; Secure; SameSite=Strict; Path=/` cookie, answers 204) and `POST /_vaultsync/session/logout` (revokes, clears the cookie, 204); both refuse a mismatched `Origin` with 403
- [x] 2.3 Add `WorkspaceVerifyController`: `GET /api/workspace/verify` reading the cookie and the proxy's `X-Forwarded-Method`, `X-Forwarded-Uri` and forwarded `Origin` and `Sec-Fetch-Mode` headers; 200 with `X-Workspace-Upstream`, 302 for navigations, 401 otherwise and on an `Origin` mismatch
- [x] 2.4 Add the sign-in page as a self-contained HTML string served at `/_vaultsync/login` with a strict `Content-Security-Policy`, in the Paper palette; it posts to the session endpoint and then loads `/`
- [x] 2.5 Confirm that `BearerGuard`, the blob endpoints and the `/ws` gateway never read the cookie; add a test that an administrator's workspace cookie alone gets 401 from `/api/admin/users`
- [x] 2.6 Tests in `packages/e2e/test/workspace.test.ts`: correct sign-in sets the cookie; wrong password gives 401 and counts towards the throttle; verify answers 200 with the right upstream; 302 for a navigation and 401 for a background request without a session; 401 on a foreign `Origin`; expiry after 7 days; disabling the user invalidates the session; sign-out revokes; cross-site sign-out is refused with 403

## 3. Compose setup

- [x] 3.1 Add `compose.yaml` with the `vaultsync` service (built from the existing Dockerfile, named data volume, published port, environment from `.env`) and the `proxy` service (Caddy, `profiles: ["hosted"]`, ports 80 and 443, volumes for certificates, the `deploy` folder mounted read-only)
- [x] 3.2 Declare the Compose variables in a `compose` section of their own (`SYNC_HOST`, `WORKSPACE_HOST`, `COMPOSE_PROFILES`, `COMPOSE_FILE`, `OBSIDIAN_IMAGE`, `CADDY_IMAGE`, `WORKSPACE_MEMORY`, `PUID`, `PGID`, `TZ`) and regenerate `.env.example` with `yarn env:check --example`; pass `VAULTSYNC_WORKSPACE_ORIGIN=https://${WORKSPACE_HOST}` to `vaultsync` only when `WORKSPACE_HOST` is set
- [x] 3.3 Write `deploy/Caddyfile`: the sync host proxied to `vaultsync:8787`; on the workspace host, `/_vaultsync/*` proxied to `vaultsync:8787`, everything else through `forward_auth` to `/api/workspace/verify` with the client's `X-Workspace-Upstream` removed first and only that header copied from the response, then `reverse_proxy` to the named upstream on port 3000; `handle_errors` serving `deploy/workspace-error.html` for 502 and 503
- [x] 3.4 Write `deploy/workspace-error.html` (no workspace for this account, with a sign-out button)
- [x] 3.5 Write `scripts/workspaces.mjs` and the `hosted:users` script: validate names, generate `compose.workspaces.yaml` (per user: service `workspace-<name>` with the pinned image, `PUID`, `PGID`, `TZ`, `shm_size: 1gb`, memory and pids limits, `restart: unless-stopped`, volume `workspace-<name>` at `/config`, network `ws-<name>`; plus the `networks` additions for `proxy` and `vaultsync`), deterministic output, never touching volumes
- [x] 3.6 Add `compose.workspaces.yaml` to `.gitignore` (`.env` is already ignored); unit-test the generator (two users, repeated run is identical, invalid name is refused, empty list)
- [x] 3.7 Check `docker compose config` for both modes: no profile yields only `vaultsync`; profile `hosted` with two generated users yields the proxy and two workspaces with the expected networks and no published workspace ports

## 4. Trial with a real workspace

- [x] 4.1 Start the hosted profile locally with one user (using `http://localhost` origins or Caddy's internal certificates) and confirm that the placeholder upstream from the copied `forward_auth` header works; if it does not, switch to the generated per-user `handle` blocks described in the design and update `design.md`
- [x] 4.2 Sign in through the page, confirm the Obsidian desktop loads and stays connected (WebSocket through the proxy), and that a second browser without a session is sent to the sign-in page
- [x] 4.3 With two users, confirm from a terminal inside one workspace that the other workspace cannot be resolved or reached, and that a forged `X-Workspace-Upstream` header does not change routing
- [x] 4.4 Try `security_opt: no-new-privileges` and a tighter memory limit; keep whatever the image tolerates and record what it does not
- [x] 4.5 Install the VaultSync plugin inside the workspace, sign it in to the sync server (the internal address in a local trial), and confirm a note edited there reaches another device and back
- [x] 4.6 Measure the memory of one idle workspace and one in active use; set the `WORKSPACE_MEMORY` default and choose the pinned `OBSIDIAN_IMAGE` and `CADDY_IMAGE` versions from the trial

## 5. Documentation and close-out

- [x] 5.1 README: a "Run with Docker Compose" section for the default mode, and an "Obsidian in the browser (optional)" section with enable and disable commands, adding and removing a user, the measured memory figure, the security notes (root inside the container, trusted users only, rootless Docker recommendation) and how to update the pinned images
- [x] 5.2 `ARCHITECTURE.md`: a deployment diagram showing the proxy, the verification call, the per-workspace networks, and the workspace as an ordinary sync device
- [x] 5.3 Add the new commands and files to the "Specifications" table and the server module table in the README
- [x] 5.4 Run `yarn typecheck` and `yarn test`; run `openspec validate add-hosted-workspaces --strict`
