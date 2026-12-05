## Context

VaultSync today is a sync server plus clients. The `add-user-accounts` change (planned, not yet applied) adds users, device tokens stored as hashes in a `devices` table with a `kind` and optional expiry, sign-in throttling, a JSON API under `/api` and an admin dashboard at `/admin`. This design builds on that change and assumes it is applied first.

The project owner wants Obsidian reachable from a browser without maintaining a custom editor, using the `linuxserver/obsidian` image behind an authenticating reverse proxy, with each user reaching their own space. It must be optional, because each workspace keeps an Electron app running.

Facts about the image, from its documentation (docs.linuxserver.io/images/docker-obsidian, read on 2026-12-05):

- Port 3000 serves the desktop over HTTP and "must be proxied"; port 3001 serves HTTPS with a self-signed certificate. The browser needs a secure context, so users must reach it over HTTPS.
- There is no authentication by default. The optional `CUSTOM_USER` and `PASSWORD` basic auth is described as suitable only for a trusted local network.
- The web interface includes a terminal with passwordless sudo: whoever reaches the desktop is root inside that container.
- `/config` is the user's home directory and the only volume. `shm_size: "1gb"` is required. `PUID`, `PGID` and `TZ` are the standard settings. Images exist for x86-64 and arm64. A GPU is optional.
- Subfolder proxying and lockdown settings are covered in the separate Selkies documentation, which was not read for this design.

Constraints from the project: the wire protocol and data directory are compatibility surfaces; `packages/core/src`, `packages/plugin/src` and `packages/headless-client/src` use erasable syntax only (this change does not touch them).

## Goals / Non-Goals

**Goals:**

- `docker compose up -d` with no options runs only the sync server and admin dashboard.
- One switch turns on Obsidian in the browser; turning it off again removes the proxy and the workspaces and leaves sync untouched.
- One address for all users; signing in with the VaultSync account lands each user in their own workspace.
- No user can reach another user's workspace, neither through the proxy nor from inside their own container.
- No second user database and no extra identity service to run.

**Non-Goals:**

- Starting and stopping workspaces on demand, or scaling beyond a hand-chosen list of users. The list is static.
- Managing workspaces from the admin dashboard. They are managed with the generator command and Compose.
- Pre-installing or pre-configuring the VaultSync plugin inside a workspace. The user installs it once, as on any device.
- Two-factor authentication or single sign-on. The workspace sign-in is as strong as a VaultSync account.
- Deployments without Docker Compose (Kubernetes, Podman, bare metal).
- GPU acceleration.
- Hardening the image itself (removing the terminal or sudo). The design contains each workspace instead.

## Decisions

### D1. Compose profiles make the feature optional

`compose.yaml` defines `vaultsync` with no profile and `proxy` with `profiles: ["hosted"]`. Workspace services live in a second file and also carry the `hosted` profile. A self-hoster who never sets the profile never pulls the Caddy or Obsidian images.

`.env.example` (generated from the declared settings, see `add-env-configuration`) documents `COMPOSE_PROFILES=hosted` and `COMPOSE_FILE=compose.yaml:compose.workspaces.yaml` in its `workspaces` section, so a plain `docker compose up -d` does the right thing in both modes.

*Alternative considered:* a separate `docker-compose.hosted.yml` that the user passes with `-f`. Rejected as the only switch because profiles also keep `docker compose pull` and `down` consistent; the second file is still used, but only for the per-user list (D4).

### D2. The proxy authenticates against VaultSync itself

Caddy's `forward_auth` sends every request for the workspace origin to `GET /api/workspace/verify` on the VaultSync server. The server answers 200 with the header `X-Workspace-Upstream: workspace-<username>` for a valid session, and otherwise 302 to the sign-in page for a page navigation or 401 for anything else. Caddy copies that one header from the verification response and proxies to `{that value}:3000`.

This reuses the accounts, password hashing, throttling and revocation from `add-user-accounts`. Disabling a user in the dashboard cuts off their workspace on the next request.

*Alternatives considered:* Authelia or Authentik in front. Rejected: a second user database to keep in step with VaultSync's, and two more services for a feature whose point is low maintenance. Basic auth built into the image: rejected, its own documentation limits it to trusted networks, and it cannot route by user.

### D3. One workspace origin, routed by identity

All users open the same origin (for example `https://obsidian.example.com`). The proxy configuration never names a user: the upstream comes from the verification response. This needs one DNS name and one certificate regardless of the number of users, avoids the image's subfolder mode (unverified), and leaves no URL by which one user could address another's workspace.

The header is trusted only because Caddy takes it from the verification response; the Caddyfile deletes any client-supplied `X-Workspace-Upstream` before `forward_auth`. The server builds the value from the session's user name, which `add-user-accounts` restricts to lowercase letters, digits, `-` and `_`, all valid in a Compose service name.

Paths under `/_vaultsync/` on the workspace origin are proxied to the VaultSync server without `forward_auth`: the sign-in page, the session endpoints and the "no workspace" page. They must be on this origin so the cookie is host-only for it.

The sync origin (`SYNC_HOST`) is also served by the same Caddy when the profile is on, so one proxy provides HTTPS for everything.

*Alternative considered:* a subdomain per user. Rejected: wildcard DNS and certificate, per-user proxy rules, and an access rule per subdomain that can be got wrong.

### D4. A static list of workspaces, written by a generator

Each workspace needs a service, a volume and a private network, and that network must also be attached to `proxy` and `vaultsync`. Four coordinated edits per user are easy to get wrong, so `scripts/workspaces.mjs` (plain Node, no dependency) writes `compose.workspaces.yaml` from the full list of user names given on the command line: `yarn workspaces mira tomas`. It validates each name against the user-name rule, is idempotent, and prints the `docker compose` command to apply the result. The generated file is git-ignored.

A workspace's volume is named after the user and is never removed by the generator or by `docker compose down`; removing a user from the list stops their container and keeps their data until the administrator deletes the volume.

*Alternative considered:* the server starting containers through the Docker socket. Rejected: mounting the socket gives the sync server root on the host, which is a poor trade for a convenience feature.

### D5. Isolation by one network per workspace

A workspace is root-in-container with a terminal, and it listens on port 3000 with no authentication. On a shared network any workspace could open any other's desktop. Each workspace therefore gets its own bridge network `ws-<username>`, joined only by that workspace, `proxy` and `vaultsync`. Workspaces publish no host ports. Only `proxy` publishes ports (80 and 443).

Each workspace runs with `shm_size: 1gb`, a memory limit (`WORKSPACE_MEMORY`, default `2g`), a process limit (`pids_limit: 512`), `restart: unless-stopped`, no extra capabilities, no devices, no Docker socket and no host bind mounts.

Workspaces keep outbound internet access so that Obsidian can install community plugins and themes.

*Alternative considered:* one shared network with inter-container communication disabled. Rejected: the bridge option disables traffic to the proxy as well.

### D6. A cookie session, scoped so it adds no cross-site surface

The streamed desktop makes page, asset and WebSocket requests that cannot carry a bearer header, so the workspace origin needs a cookie. `add-user-accounts` rejected cookies for the dashboard to avoid CSRF handling; here the cookie is accepted with a narrow scope:

- `POST /_vaultsync/session` with `{username, password}` runs the same credential check and throttle as `POST /api/auth/login` and issues a token of kind `workspace` in the `devices` table, valid for 7 days. Like `web` tokens it is not listed as a device or client.
- The token is set as cookie `vaultsync_workspace`: `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, host-only.
- Only two endpoints read the cookie: the verification endpoint and `POST /_vaultsync/session/logout`. Every `/api` endpoint keeps requiring a bearer header and ignores cookies, so the cookie cannot be used to call the sync or admin API from another site.
- `SameSite=Strict` keeps the cookie off cross-site requests, including cross-site WebSocket handshakes. As a second check, the verification endpoint answers 401 when the forwarded request carries an `Origin` header that is not the configured workspace origin, and the session endpoints refuse a request whose `Origin` differs.

Seven days is a trade-off between re-entering a password daily and how long a stolen cookie stays useful; revoking is immediate through sign-out or disabling the user.

### D7. The feature is off in the server unless an origin is configured

`VAULTSYNC_WORKSPACE_ORIGIN` (for example `https://obsidian.example.com`) is the single server-side switch. It is declared as the `switch` variable of an optional `workspaces` section in `packages/core/src/settings.ts` (the mechanism from `add-env-configuration`), and `main.ts` reads that section with `readSection`: `null` means the part is off. Unset, `WorkspaceModule` is not registered and all its paths answer 404, so a server without the profile exposes nothing new. Set, it must be an `https://` origin (or `http://localhost` for local trials), otherwise the server refuses to start; the value is used for the `Origin` checks and for redirects. `compose.yaml` passes it from `WORKSPACE_HOST` only when the profile is on.

The verification endpoint is meant for the proxy only, but it is harmless if reached directly: it reveals nothing without a valid cookie.

### D8. The sign-in page is plain HTML served by the server

One self-contained HTML page with inline CSS and a few lines of script, in the Paper palette already used by the dashboard, served at `/_vaultsync/login` with a `Content-Security-Policy` that allows no external sources. It needs no build step and does not depend on the dashboard bundle. A second static page, served by Caddy for a 502 from a missing upstream, tells a signed-in user that no workspace is set up for their account and offers sign-out.

### D9. Inside the workspace, VaultSync is an ordinary device

The user installs the plugin once (BRAT or manual copy) and signs in with the public sync URL. The workspace then shows up in the dashboard as a device of that user with the name they gave it. Nothing in the sync protocol knows that a device is hosted.

The README recommends the public sync URL rather than the internal `http://vaultsync:8787`, so the same vault settings work if the user later copies the vault elsewhere.

## Risks / Trade-offs

- [A workspace user is root inside their container; a container escape would reach the host] → No privileged mode, devices, socket or host mounts; memory and process limits; the README states plainly that workspaces are for people the administrator trusts and recommends rootless Docker or user-namespace remapping for anyone who wants a stronger boundary.
- [A workspace can reach the VaultSync server's port directly on its private network] → It gets nothing there without a valid token; this is the same exposure as the public sync URL.
- [The image's exact behaviour behind Caddy (WebSocket paths, whether `no-new-privileges` or a read-only root would break it, memory actually used) is not verified] → Task group 4 is a hands-on trial with one workspace before the documentation states numbers; the memory default and any extra hardening flags are set from what that trial shows.
- [Whether Caddy accepts a placeholder taken from a copied `forward_auth` header as the upstream address] → Checked first in the trial. Fallback: the generator also writes one `handle` block per user into an imported Caddy snippet, matching on the header value; routing stays identity-based and the rest of the design is unchanged.
- [Each workspace holds memory whether or not it is in use] → Static list, a limit per container, documentation of the measured figure, and `docker compose stop workspace-<name>` for an idle one.
- [Stolen session cookie] → HttpOnly, Secure, SameSite=Strict, host-only, 7-day expiry, revoked by sign-out or by disabling the user.
- [A user signs in but has no container] → Caddy's error page explains it instead of a bare 502.
- [Upgrading the Obsidian image can change its behaviour] → The Compose file pins a version tag through `OBSIDIAN_IMAGE` in `.env.example` rather than `latest`.

## Migration Plan

Additive and opt-in; nothing to migrate for existing installations.

To enable on a server already running 0.2 with accounts:

1. Point two DNS names at the host (`SYNC_HOST`, `WORKSPACE_HOST`) and open ports 80 and 443.
2. Copy `.env.example` to `.env`; set both hosts and `COMPOSE_PROFILES=hosted`.
3. `yarn workspaces <user> [<user>...]`, then `docker compose up -d`.
4. Each user opens the workspace origin, signs in, installs the VaultSync plugin and signs in there.

**Rollback:** remove `COMPOSE_PROFILES` from `.env` and run `docker compose up -d --remove-orphans`. The proxy and workspaces stop; the sync server keeps running on its published port; workspace volumes remain. Existing workspace sessions in `devices` simply expire.

## Open Questions

- Should a workspace session last 7 days, or a shorter time? 7 days is assumed.
- Is "installs the plugin once by hand" acceptable for the first release, or is pre-seeding the plugin into new workspaces wanted? Left out as a non-goal for now.
- Memory default per workspace: `2g` is a placeholder until the trial in task group 4 measures real use.
