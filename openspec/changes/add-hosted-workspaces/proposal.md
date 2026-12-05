## Why

Obsidian has no web version, so a user on a borrowed or locked-down computer cannot reach their vault. Running the real Obsidian desktop app in a container and streaming it to the browser (`linuxserver/obsidian`) solves that without building and maintaining an editor of our own. It costs a running Electron app per user, so it must be something a self-hoster opts into: the sync server and its admin dashboard remain the whole default installation.

## What Changes

- A Docker Compose setup is added to the repository. With no options it starts only the VaultSync server (sync, API and admin dashboard), which is all a resource-conscious self-hoster needs.
- An optional `hosted` Compose profile adds a reverse proxy (Caddy) with automatic HTTPS and one `linuxserver/obsidian` container ("workspace") per chosen user, each with its own persistent volume and its own isolated network.
- A small generator command writes the per-user Compose file from a list of user names, so adding or removing a workspace is one command and a `docker compose up -d`.
- A user opens one address, the workspace origin, signs in with their VaultSync username and password, and is taken to their own workspace. The proxy asks the VaultSync server who the visitor is on every request and routes by that answer; no user can address another user's workspace.
- The server gains a browser session for the workspace origin (an httpOnly cookie), a sign-in page, a sign-out endpoint and a verification endpoint for the proxy. They exist only when the server is started with a workspace origin configured; otherwise they answer 404.
- Inside a workspace the user installs the VaultSync plugin and signs in like on any other device. The workspace then appears as one more device of that user.
- Documentation: how to turn the profile on and off, what it costs in memory, and the security properties and limits of a streamed desktop.

Nothing changes for an installation that does not enable the profile. No wire protocol message and no existing table changes.

## Capabilities

### New Capabilities
- `hosted-workspaces`: the optional Compose profile: the proxy, one Obsidian container per user, isolation between workspaces, resource limits, the generator command, and what stays off by default.
- `workspace-access`: how a browser signs in to the workspace origin, the session cookie, the verification endpoint the proxy calls, routing a signed-in user to their own workspace, and sign-out.

### Modified Capabilities
- `server-runtime`: gains the workspace-origin setting that switches the workspace endpoints on, and a Compose file as a supported way to run the server. Added requirements only; no existing requirement changes.

## Impact

- **Depends on `add-user-accounts`.** Sign-in, device tokens with expiry and revocation, sign-in throttling and the `devices` table come from that change. This change cannot be applied before it.
- **Server** (`packages/server/src`): a new `WorkspaceModule` (session controller, verification controller, sign-in page) registered only when a workspace origin is configured; `ServerOptions` and `ServerConfig` gain `workspaceOrigin`; `main.ts` reads `VAULTSYNC_WORKSPACE_ORIGIN`; `DevicesService` issues and resolves tokens of kind `workspace`.
- **Data directory**: no schema change. Workspace sessions are rows in the existing `devices` table with a new `kind` value, which an older server ignores.
- **Repository root**: `compose.yaml`, `deploy/Caddyfile`, `deploy/workspace-error.html`, a `workspaces` section in the existing `.env.example`, `scripts/workspaces.mjs`, and `compose.workspaces.yaml` (generated, git-ignored).
- **Dependencies**: no new npm dependency. Two container images at run time, only with the profile on: `caddy` and `lscr.io/linuxserver/obsidian`.
- **Plugin, CLI, shared core**: unchanged.
- **Docs**: README section "Obsidian in the browser (optional)", `ARCHITECTURE.md` deployment diagram.
