# VaultSync

Self-hosted realtime sync for Obsidian vaults: one small Node server, one Obsidian plugin, no CouchDB.

## How it works

- The server keeps one current version ("head") per file, identified by the SHA-256 of its content, plus a history of changes. File contents are stored once per hash on disk.
- A device may replace a head only if it names the version it started from. If another device got there first, the push is refused and the device merges:
  - Markdown and text files are merged line by line (three-way).
  - If both sides changed the same lines, or the file is binary, the server version stays in place and the local version is saved next to it as `name (conflict <device> <time>).ext`.
  - An edit always beats a concurrent delete.
- Changes are pushed to other devices over a WebSocket as you type: the plugin sends a note's text about 150 ms after a keystroke, without waiting for Obsidian to save it, and updates open notes on other devices in place. On every (re)connect a device catches up on missed changes and rescans its vault, so being offline needs no special handling.
- Sync is paused, not propagated, when most of a vault's files vanish locally.
- Every person has an account. A device signs in with a username and password and gets its own token, which can be revoked without affecting any other device. Each vault has members with a role: owners and editors can change it, readers only receive it.
- An admin dashboard at `/admin` shows who is connected, how much each user and machine changed, and the vaults, and is where users and vault members are managed.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the internals, with flow charts.

## Server

The server is a [NestJS](https://nestjs.com) application. Requires Node 24 or newer and [Yarn](https://yarnpkg.com); the exact Yarn release is pinned in the repository, so any installed `yarn` runs the right one. Use `yarn`, not `npm`, to install.

```sh
yarn install
yarn build:dashboard
VAULTSYNC_ADMIN_PASSWORD='a-long-password' VAULTSYNC_DATA=./data PORT=8787 yarn server
```

`yarn server` compiles the server into `packages/server/dist/` and starts it. To start an already compiled server without rebuilding, use `yarn start`. `yarn build:dashboard` builds the admin dashboard into `packages/dashboard/dist`; without it the server runs normally and `/admin` answers 404. The same goes for `yarn build:web` and the [web editor](#web-editor) at `/app`.

Or with Docker, which builds both:

```sh
docker build -t vaultsync .
docker run -d -p 8787:8787 -v vaultsync-data:/data -e VAULTSYNC_ADMIN_PASSWORD='a-long-password' vaultsync
```

| Variable | Meaning |
| --- | --- |
| `VAULTSYNC_ADMIN_PASSWORD` | Password of the first administrator, at least 12 characters. Needed only for the first start, while the server has no users; ignored afterwards. |
| `VAULTSYNC_ADMIN_USER` | Name of the first administrator. Default `admin`. |
| `VAULTSYNC_DATA` | Data directory. Default `./data`. |
| `PORT` | Default `8787`. |

### Run with Docker Compose

[`compose.yaml`](compose.yaml) does the same as the two Docker commands above, with the settings in `.env`:

```sh
cp .env.example .env    # then fill in VAULTSYNC_ADMIN_PASSWORD
chmod 600 .env
docker compose up -d
```

This starts one container: the server, with sync, the API and the dashboard on port 8787 (`PORT` in `.env` changes the published port) and its data in the volume `vaultsync-data`. Nothing else is pulled or started. `docker compose logs -f vaultsync` shows its log, and `docker compose up -d --build` rebuilds it after an update.

The same file can also run Obsidian in the browser for chosen users. That is off unless you turn it on: see [Obsidian in the browser](#obsidian-in-the-browser-optional).

### Configuration

Settings can be typed on the command line as above, or kept in a file:

```sh
cp .env.example .env    # then fill in VAULTSYNC_ADMIN_PASSWORD
chmod 600 .env          # it holds a password
yarn env:check          # shows every setting, where it came from, and any mistake
yarn server
```

- **One file for everything.** [`.env.example`](.env.example) lists every variable of every part, with its default. `.env` is ignored by Git.
- **Read from the folder a program is started in.** The server and the headless client read `.env` in their working directory, and never a parent folder's. `VAULTSYNC_ENV_FILE` names a different file.
- **The real environment wins.** A variable set in the environment overrides the file, so `PORT=9000 yarn server` works for one run. With Docker, pass the same file as real variables: `docker run --env-file .env ...`.
- **Checked at start.** An invalid value (a port that is not a number, an address that is not `http://` or `https://`) stops the start with a message naming the variable, before anything is created. Passwords and tokens are never printed.
- **Optional parts stay off until configured.** A part marked optional in `.env.example` is not set up at all while none of its variables is set. Setting only some of them is treated as a mistake and reported. Obsidian in the browser is such a part: the server sets up nothing for it until `VAULTSYNC_WORKSPACE_ORIGIN` is set.
- **Keep to plain `NAME=value` lines** without quotes, so that other tools reading the same file (Docker Compose, for instance) see the same values.

The dashboard and the Obsidian plugin take no variables: the dashboard talks to the server that serves it, and the plugin is set up inside Obsidian.

Put it behind an HTTPS reverse proxy (Caddy, nginx) that forwards WebSocket upgrades; Obsidian mobile requires HTTPS, and passwords and tokens must not travel over plain HTTP. To back up, copy the data directory.

### Users and vaults

Open `https://your-server/admin` and sign in as the administrator. From there:

- **Users:** create an account for each person. Only administrators create accounts; there is no self-registration. An administrator can also reset a password, disable a user, and revoke a single device (a lost phone, say).
- **Vaults:** add users to a vault as owner, editor or reader. A user can also create a vault themselves from the plugin, and then owns it; adding further members is done here.
- **Overview and Clients:** which machines are connected to which vault, and how many changes and conflicts each user and machine produced today or over the last 7 or 30 days.

A user's password is stored only as a salted scrypt hash, and a device's token only as a SHA-256 hash.

### Upgrading from 0.1

Version 0.2 replaces the shared `VAULTSYNC_TOKEN` with user accounts. Upgrade the server first, then the clients.

1. Stop the server and copy the data directory as a backup.
2. Start 0.2 with `VAULTSYNC_ADMIN_PASSWORD` set and `VAULTSYNC_TOKEN` removed. The database is upgraded in place, and the administrator becomes the owner of every existing vault. Vault contents, history and sequence numbers are not touched.
3. In `/admin`, create the users and add each to their vaults.
4. Update the plugin on each device and sign in. Sync resumes from where the device left off; nothing is downloaded again.

Until a device signs in, a 0.1 plugin shows a sync error and changes nothing locally. To roll back, start 0.1 again on the same data directory with the old `VAULTSYNC_TOKEN` (and downgrade the plugins): the upgrade only adds tables and columns, which 0.1 ignores.

### Web editor

The server also serves a small editor at `https://your-server/app/`: sign in with a VaultSync account and read and edit the notes and drawings of your vaults in any browser, with nothing to install. Build it once with `yarn build:web` (the Docker image includes it).

- **Notes.** A Write mode that shows Markdown formatted as you type (the markers appear on the line you are on), with task checkboxes, `[[wikilinks]]` and embedded images and drawings, and a Read mode. Changes are saved as you type and reach other devices as fast as edits made in Obsidian; edits from other devices appear in the open note, with the name of the device.
- **Drawings.** `name.excalidraw.md` files open in the [Excalidraw](https://github.com/excalidraw/excalidraw) canvas and are saved in the format of the Obsidian Excalidraw plugin.
- **Finding things.** The file tree, and quick open with Ctrl+K or ⌘K: names are matched as you type, note contents by the server.
- **Vaults.** The switcher lists the vaults you are a member of. In a vault where you are a reader, everything is read only.

What it is not: it is not Obsidian. It runs no plugins, and shows callouts, Dataview and embedded notes as plain text. It needs a connection (offline it is read only), has no phone layout, and does not upload attachments. For the real Obsidian in a browser, see the next section; a server can offer either, both or neither.

- **Nothing stays on the computer.** The editor keeps no copy of the vault. It reads the list of files and each opened document from the server. The session lives in the browser tab only, ends when the tab is closed or after twelve hours, and "Sign out" ends it on the server.
- **Concurrent edits are safe.** Every save names the version it started from. If another device changed the note meanwhile, the two are merged line by line; if they changed the same lines, your version is kept as a conflict copy, exactly as on the other clients. A drawing changed on two devices at once is always kept twice.
- **It asks no other server for anything.** Fonts and the drawing canvas are part of the build, and the editor is served with a Content-Security-Policy that allows only its own origin.
- **Drawings and Obsidian.** The file format belongs to a third-party plugin and was implemented from its documented layout. Until it has been checked against files saved by Obsidian itself (an open task in `openspec/changes/add-web-editor/`), keep a copy of an important drawing before editing it here. A file the editor cannot read as a drawing is shown as text and is not rewritten.

### Obsidian in the browser (optional)

Obsidian has no web version. This option runs the real Obsidian desktop application in a container on your server, one per user, and shows it in a browser tab (the [`linuxserver/obsidian`](https://docs.linuxserver.io/images/docker-obsidian) image). A user opens one address, signs in with their VaultSync account, and gets their own Obsidian; the VaultSync plugin inside it syncs like on any other device.

It is off by default, and you may never need it: sync and the dashboard do not depend on it. It costs a running desktop application per user, whether or not anyone is looking at it.

| | Measured with Obsidian 1.15.1 on arm64 |
| --- | --- |
| A workspace nobody has opened | about 190 MB of memory |
| A workspace in use, small vault, VaultSync plugin | about 410 MB |
| The reverse proxy | about 20 MB |
| Download, once | about 880 MB for the Obsidian image |

Large vaults and community plugins need more. Each workspace is limited to `WORKSPACE_MEMORY` (default `2g`); one that goes over is stopped and restarted, and the others are not affected.

**Turning it on.** You need two DNS names pointing at the server, one for sync and one for the workspaces, and ports 80 and 443 open. The proxy (Caddy) obtains the certificates itself.

1. In `.env`:

   ```sh
   COMPOSE_PROFILES=hosted
   COMPOSE_FILE=compose.yaml:compose.workspaces.yaml
   SYNC_HOST=sync.example.com
   WORKSPACE_HOST=obsidian.example.com
   ```

2. Say who gets a workspace. The names are VaultSync user names, and the list is always the complete one:

   ```sh
   yarn hosted:users mira tomas     # or, without Yarn: node scripts/workspaces.mjs mira tomas
   docker compose up -d --remove-orphans
   ```

   This writes `compose.workspaces.yaml` (ignored by Git) and starts the proxy, `workspace-mira` and `workspace-tomas`. Devices now sync with `https://sync.example.com`, and the dashboard is at `https://sync.example.com/admin`.

3. Each user opens `https://obsidian.example.com`, signs in, and creates or opens a vault under `/config`. They install the VaultSync plugin once ([with BRAT](#install-with-brat) or [by hand](#install-by-hand)) and sign in to it with the sync address, `https://sync.example.com`. The workspace then appears in the dashboard as one more device of that user.

**Adding or removing a user.** Run `yarn hosted:users` again with the new complete list, then `docker compose up -d --remove-orphans`. A user left out loses their container and keeps their volume (`vaultsync_workspace-<name>`, holding their Obsidian settings and the vault copy), so adding them back later restores it. Delete the volume yourself with `docker volume rm` when it is no longer wanted. A signed-in user without a workspace sees a page that says so.

**Signing out.** A session lasts seven days. `https://obsidian.example.com/_vaultsync/login` has a "Sign out of this browser" button; use it on a computer that is not yours. Disabling a user in the dashboard ends their sessions at once.

**Turning it off.** Remove the four lines from `.env`, then:

```sh
docker compose --profile hosted down --remove-orphans
docker compose up -d
```

The proxy and the workspaces are removed, the server comes back on its own port after a few seconds, and no volume is deleted. (`docker compose up -d --remove-orphans` alone is not enough here: Compose leaves the containers of a profile that is no longer active running.)

**What protects a workspace, and what does not.**

- The Obsidian image itself has no sign-in: anybody who reaches its port has the desktop. Here nobody reaches it except through the proxy, and the proxy asks the VaultSync server on every request who the visitor is. There is no address that selects another user's workspace; the server names the container from the session, and a header sent by the visitor to the same effect is discarded.
- Each workspace is on a network of its own, shared only with the proxy and the server. One workspace cannot resolve or connect to another, and none publishes a port on the host.
- The session is a cookie that scripts cannot read and that other sites cannot cause to be sent (`HttpOnly`, `Secure`, `SameSite=Strict`). It opens the workspace and nothing else: the API, the dashboard and sync do not accept it.
- **Workspaces are for people you trust.** The desktop includes a terminal, and the user can run any program inside their container and reach the internet from it. The containers run without extra privileges, with `no-new-privileges` (so `sudo` in that terminal does not work), with no access to Docker or to the host's files, and with memory and process limits. That is containment by an ordinary container, not a security boundary against a determined attacker. For a stronger one, run Docker in [rootless mode](https://docs.docker.com/engine/security/rootless/) or with user-namespace remapping.
- The copy of the vault inside a workspace is stored on the server in plain form, like the sync server's own data.

**Updating the images.** The Obsidian and Caddy images are pinned to a version (see `OBSIDIAN_IMAGE` and `CADDY_IMAGE` in `.env.example`), so a restart never changes them by surprise. To upgrade, set the new tag in `.env` and run `docker compose pull && docker compose up -d`. Obsidian's settings and vaults are in the volumes and survive it.

**Without Compose.** The server's part is one setting, `VAULTSYNC_WORKSPACE_ORIGIN=https://obsidian.example.com`, which switches on the sign-in page (`/_vaultsync/login`) and the check a proxy calls (`GET /api/workspace/verify`, answering 200 with `X-Workspace-Upstream: workspace-<user>`, or 302 or 401). [`deploy/Caddyfile`](deploy/Caddyfile) shows how a proxy uses it.

## Obsidian plugin

### Install with BRAT

[BRAT](https://github.com/TfTHacker/obsidian42-brat) installs a plugin straight from its GitHub releases and keeps it updated, on desktop and mobile.

1. In Obsidian, open Settings → Community plugins, turn off Restricted mode if it is on, then browse for "BRAT", install it and enable it.
2. Open Settings → BRAT and choose "Add beta plugin".
3. Paste this repository's address, `https://github.com/<user>/<repo>`, pick "Latest version" and confirm.
4. Enable VaultSync under Settings → Community plugins.
5. Open Settings → VaultSync and choose "Sign in". Enter the server address, your username and password, and a name for this device.
6. Pick the vault to sync from the list the server shows, or start a new vault from the current folder. In an empty Obsidian vault the chosen vault is downloaded; in a folder that already has notes you are asked to confirm that they will be merged with the vault.

Repeat on each device. BRAT checks for new releases when Obsidian starts; to update at once, run the command "BRAT: Check for updates to all beta plugins and UPDATE".

### Publishing a release (for BRAT to pick up)

BRAT downloads `main.js` and `manifest.json` from the assets of a GitHub release, so each version needs one:

1. Bump the version and update `CHANGELOG.md` with [standard-version](https://github.com/conventional-changelog/standard-version):

   ```sh
   yarn release                      # the very first time: yarn release --first-release
   ```

   It reads the commits since the last tag, picks the next version, writes it to the root `package.json`, the `package.json` of every package and `packages/plugin/manifest.json`, adds the new section to `CHANGELOG.md`, commits and creates a tag equal to the version number (no `v` prefix, which is what BRAT expects). To choose the version yourself: `yarn release --release-as 1.0.0`.

2. Build the plugin, so the built `manifest.json` carries the new version:

   ```sh
   yarn build:plugin
   ```

3. Push the commit and tag, then create the GitHub release from that tag, attaching the two built files:

   ```sh
   git push --follow-tags origin main
   gh release create 0.1.0 packages/plugin/dist/main.js packages/plugin/dist/manifest.json --title 0.1.0 --notes "See CHANGELOG.md"
   ```

The repository must be public, and the release must not be a draft.

The changelog is built from commit messages, so write them as [Conventional Commits](https://www.conventionalcommits.org): `fix: ...` and `feat: ...` appear in the changelog, and `feat!: ...` or a `BREAKING CHANGE:` footer marks a breaking change.

### Install by hand

```sh
yarn build:plugin
```

Copy `packages/plugin/dist/main.js` and `packages/plugin/dist/manifest.json` into `<vault>/.obsidian/plugins/vaultsync/`, enable the plugin, then choose "Sign in" in its settings and pick a vault, as described above.

## Headless client

Keeps a plain folder in sync, for a server-side mirror or backups:

```sh
# Once: sign in. Asks for the password (or reads VAULTSYNC_PASSWORD) and lists your vaults.
yarn client login --url https://sync.example.com --user mira --dir /path/to/folder
# Then run the mirror.
yarn client --url https://sync.example.com --vault notes --dir /path/to/folder
# To sign this folder out again:
yarn client logout --dir /path/to/folder
```

`login` saves a device token (never the password) in `.vaultsync/credentials.json` inside the folder, readable only by you. Where a file is impractical, pass the token in `VAULTSYNC_DEVICE_TOKEN` instead.

Each option can also be a variable, in the environment or in `.env`: `VAULTSYNC_URL`, `VAULTSYNC_USER`, `VAULTSYNC_VAULT`, `VAULTSYNC_DIR` and `VAULTSYNC_DEVICE`. With those set, `yarn client login` and `yarn client` need no options. An option on the command line wins over its variable.

## Development

The repository is a Yarn workspaces monorepo. Each part is a private package under `packages/`:

| Directory | Package | What it is | Uses |
| --- | --- | --- | --- |
| `packages/core` | `@vaultsync/core` | The sync engine, the wire protocol and the API client. Compiled to `dist/`. | nothing |
| `packages/server` | `@vaultsync/server` | The NestJS server. Compiled to `dist/`. | core, dashboard, web |
| `packages/dashboard` | `@vaultsync/dashboard` | The admin dashboard. Bundled to `dist/`. | ui |
| `packages/web` | `@vaultsync/web` | The web editor (Next.js, exported as static files to `dist/`). | core, ui |
| `packages/ui` | `@vaultsync/ui` | The palette, fonts and MUI theme shared by the dashboard and the editor. Source only. | nothing |
| `packages/plugin` | `@vaultsync/obsidian-plugin` | The Obsidian plugin. Bundled to `dist/main.js`. | core |
| `packages/headless-client` | `@vaultsync/headless-client` | The headless client. Runs from source. | core |
| `packages/e2e` | `@vaultsync/e2e` | The end-to-end tests. | core, server, plugin, headless-client |

A package uses another only by its name (`@vaultsync/core/protocol`) and only when it lists it in its own `package.json`; third-party dependencies belong to the package that imports them.

```sh
yarn install       # once after cloning
yarn build         # every package, in dependency order
yarn test          # end-to-end tests: real server, two or more simulated devices
yarn typecheck     # every package
yarn build:server      # core and the server only (test and typecheck do this themselves)
yarn build:dashboard   # bundle the admin dashboard into packages/dashboard/dist
yarn build:web         # export the web editor into packages/web/dist
yarn build:plugin      # bundle the plugin into packages/plugin/dist
yarn dev               # a running server and dashboard that follow your edits (see below)
```

### Developing

These keep a local system running while you edit, each in one terminal. Ctrl+C stops everything it started.

```sh
yarn dev               # the server and the dashboard
yarn dev:plugin        # the Obsidian plugin
yarn dev:client --url http://localhost:8787 --vault notes --dir /path/to/folder
yarn dev:all           # the server, the dashboard and the plugin
yarn dev:web           # the web editor on http://localhost:3100/app/, talking to the server of `yarn dev`
```

| Command | What follows your edits |
| --- | --- |
| `yarn dev` | `core` and the server are recompiled, and the server restarts when its compiled code (or the core code it uses) changes. The dashboard bundle is rebuilt; reload `/admin/` to see it. |
| `yarn dev:plugin` | `core` is recompiled and the plugin bundle rebuilt into `packages/plugin/dist`. |
| `yarn dev:client` | The headless client restarts when its source or `core` changes. It takes the same arguments and variables as `yarn client`. |

Every line of output starts with the part it came from (`[core]`, `[server]`, `[dashboard]`, `[plugin]`, `[client]`). A change that does not compile shows its error and leaves the last working version running.

- **Settings.** The server reads `.env` as usual, so a first run needs `VAULTSYNC_ADMIN_PASSWORD` there. A change to `.env` is not picked up while running: stop and start again.
- **Trying the plugin in Obsidian.** Set `VAULTSYNC_DEV_VAULT` in `.env` to the folder of a vault you keep for development. `yarn dev:plugin` then copies every successful build into that vault's `.obsidian/plugins/vaultsync/` folder, along with a `.hotreload` marker: with the community plugin "Hot-Reload" installed in that vault, Obsidian reloads VaultSync by itself; without it, turn the plugin off and on. Only `main.js`, `manifest.json` and `.hotreload` are written; the plugin's saved sign-in and sync state are left alone. Without the variable, nothing is written outside the repository.
- **One part alone.** Each package has its own `dev` script, for example `yarn workspace @vaultsync/dashboard dev`.
- **Why not NestJS's own watch mode.** `nest start --watch` comes from the `@nestjs/cli` package, which this repository does not use: the server is compiled with plain `tsc`, like every other package, and Nest's watcher would not notice changes in `core`. `yarn dev` uses TypeScript's and esbuild's watch modes and Node's `--watch`, with no extra dependency.

The core is compiled, and the other packages use its compiled output, so after changing something in `packages/core` rebuild it (`yarn build:core`, or any of the commands above that do) before running the client or the plugin build by hand.

The server is laid out as NestJS modules under `packages/server/src/`, one folder per concern:

| Folder | What it holds |
| --- | --- |
| `sync/` | The WebSocket gateway on `/ws`: `hello`, `push`, and sending changes to the other devices. Also who is connected. |
| `blobs/` | HTTP upload and download of file contents. |
| `storage/` | The SQLite database (heads, history, and the tables the other modules use) and the blob files on disk. |
| `accounts/` | Users and their passwords, signed-in devices and their tokens, vault members and roles, and the first-start administrator. |
| `auth/` | Sign-in and sign-out under `/api/auth`, the sign-in throttle, and the guards that check a request's token. |
| `vaults/` | `/api/vaults`: the vaults a user can sync, and creating one. |
| `stats/` | Reading the change and conflict counters. |
| `admin/` | `/api/admin`: what the dashboard reads and changes. |
| `compaction/` | Hourly removal of short-lived old versions. |
| `config/` | The server's settings, injectable everywhere as `ServerConfig`. |
| `health/` | `/health`. |

To add a feature, add a folder with its own module and list it in `packages/server/src/app.module.ts`. Server code uses decorators, so unlike the plugin and the headless client it cannot run straight from the `.ts` files.

The dashboard lives in `packages/dashboard/src/` (React, MUI, TanStack Query) and is bundled by esbuild; the server serves the result as static files.

## Specifications

What the project does today is written down as [OpenSpec](https://github.com/Fission-AI/OpenSpec) specifications in `openspec/specs/`, one folder per capability, each a list of requirements with scenarios:

| Spec | Covers |
| --- | --- |
| `sync-protocol` | The WebSocket messages between devices and server. |
| `server-authentication` | The shared token and vault names. |
| `version-store` | Heads, sequence numbers, history, and when a push is accepted. |
| `blob-storage` | Storing and transferring file contents over HTTP. |
| `history-compaction` | Removing short-lived old versions. |
| `server-runtime` | Configuration, health check, shutdown, Docker. |
| `client-sync-engine` | The sync logic on each device. |
| `conflict-resolution` | Merging, conflict copies, edit versus delete. |
| `sync-safety` | The rules that keep sync from destroying data. |
| `obsidian-plugin` | Settings, commands, live typing, background sync. |
| `headless-client` | The command-line folder mirror. |
| `plugin-distribution` | Building, versioning, releases, BRAT, licence. |
| `web-editor`, `web-markdown-editing`, `web-drawings`, `remote-vault-client`, `vault-search` | The web editor at `/app`, the client it works through, and content search. In `openspec/changes/add-web-editor/` until that change is archived. |
| `hosted-workspaces` | The optional Compose profile: proxy, one Obsidian per user, isolation, `yarn hosted:users`. In `openspec/changes/add-hosted-workspaces/` until that change is archived. |
| `workspace-access` | Signing in to the workspace address, the session cookie, the proxy's check. Likewise. |

```sh
npx @fission-ai/openspec list --specs               # list the specs
npx @fission-ai/openspec validate --specs --strict  # check their format
```

A new feature starts as a change proposal under `openspec/changes/`, which is merged into these specs when the work is done. In Claude Code, `/openspec-propose "your idea"` creates one.

## Not implemented yet

- Syncing `.obsidian` settings, plugins and themes (all dot-folders are skipped).
- End-to-end encryption: the server stores file contents in plain form.
- A UI for browsing and restoring old versions (the history is kept in `vaultsync.db` and the blob folder; after an hour, versions that were replaced within five minutes are removed).
- Users changing their own password (an administrator resets it), and vault owners managing members themselves (an administrator does).
- Empty folders are not synced.

## License

[MIT](LICENSE)
