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

See [ARCHITECTURE.md](ARCHITECTURE.md) for the internals, with flow charts.

## Server

The server is a [NestJS](https://nestjs.com) application. Requires Node 24 or newer.

```sh
npm ci
VAULTSYNC_TOKEN='a-long-random-secret' VAULTSYNC_DATA=./data PORT=8787 npm run server
```

`npm run server` compiles the server into `dist/` and starts it. To start an already compiled server without rebuilding, use `npm start`.

Or with Docker:

```sh
docker build -t vaultsync .
docker run -d -p 8787:8787 -v vaultsync-data:/data -e VAULTSYNC_TOKEN='a-long-random-secret' vaultsync
```

Put it behind an HTTPS reverse proxy (Caddy, nginx) that forwards WebSocket upgrades; Obsidian mobile requires HTTPS. To back up, copy the data directory.

## Obsidian plugin

### Install with BRAT

[BRAT](https://github.com/TfTHacker/obsidian42-brat) installs a plugin straight from its GitHub releases and keeps it updated, on desktop and mobile.

1. In Obsidian, open Settings → Community plugins, turn off Restricted mode if it is on, then browse for "BRAT", install it and enable it.
2. Open Settings → BRAT and choose "Add beta plugin".
3. Paste this repository's address, `https://github.com/<user>/<repo>`, pick "Latest version" and confirm.
4. Enable VaultSync under Settings → Community plugins.
5. Open Settings → VaultSync, fill in the server URL, token and a vault name, then turn on "Enable sync". Use the same vault name on every device.

Repeat on each device. BRAT checks for new releases when Obsidian starts; to update at once, run the command "BRAT: Check for updates to all beta plugins and UPDATE".

### Publishing a release (for BRAT to pick up)

BRAT downloads `main.js` and `manifest.json` from the assets of a GitHub release, so each version needs one:

1. Bump the version and update `CHANGELOG.md` with [standard-version](https://github.com/conventional-changelog/standard-version):

   ```sh
   npm run release                      # the very first time: npm run release -- --first-release
   ```

   It reads the commits since the last tag, picks the next version, writes it to `package.json`, `package-lock.json` and `src/plugin/manifest.json`, adds the new section to `CHANGELOG.md`, commits and creates a tag equal to the version number (no `v` prefix, which is what BRAT expects). To choose the version yourself: `npm run release -- --release-as 1.0.0`.

2. Build the plugin, so the built `manifest.json` carries the new version:

   ```sh
   npm run build:plugin
   ```

3. Push the commit and tag, then create the GitHub release from that tag, attaching the two built files:

   ```sh
   git push --follow-tags origin main
   gh release create 0.1.0 dist/plugin/main.js dist/plugin/manifest.json --title 0.1.0 --notes "See CHANGELOG.md"
   ```

The repository must be public, and the release must not be a draft.

The changelog is built from commit messages, so write them as [Conventional Commits](https://www.conventionalcommits.org): `fix: ...` and `feat: ...` appear in the changelog, and `feat!: ...` or a `BREAKING CHANGE:` footer marks a breaking change.

### Install by hand

```sh
npm run build:plugin
```

Copy `dist/plugin/main.js` and `dist/plugin/manifest.json` into `<vault>/.obsidian/plugins/vaultsync/`, enable the plugin, then fill in the server URL, token and a vault name in its settings and turn on "Enable sync". Use the same vault name on every device.

## Headless client

Keeps a plain folder in sync, for a server-side mirror or backups:

```sh
VAULTSYNC_TOKEN=... npm run client -- --url https://sync.example.com --vault notes --dir /path/to/folder
```

## Development

```sh
npm test          # end-to-end tests: real server, two or more simulated devices
npm run typecheck
npm run build:server   # compile the server only (tests and typecheck do this themselves)
```

The server is laid out as NestJS modules under `src/server/`, one folder per concern:

| Folder | What it holds |
| --- | --- |
| `sync/` | The WebSocket gateway on `/ws`: `hello`, `push`, and sending changes to the other devices. |
| `blobs/` | HTTP upload and download of file contents. |
| `storage/` | The SQLite store (heads and history) and the blob files on disk. |
| `auth/` | The token check, and the guard that protects the HTTP endpoints. |
| `compaction/` | Hourly removal of short-lived old versions. |
| `config/` | The server's settings, injectable everywhere as `ServerConfig`. |
| `health/` | `/health`. |

To add a feature, add a folder with its own module and list it in `src/server/app.module.ts`. Server code uses decorators, so unlike the plugin and the headless client it cannot run straight from the `.ts` files.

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

```sh
npx @fission-ai/openspec list --specs               # list the specs
npx @fission-ai/openspec validate --specs --strict  # check their format
```

A new feature starts as a change proposal under `openspec/changes/`, which is merged into these specs when the work is done. In Claude Code, `/openspec-propose "your idea"` creates one.

## Not implemented yet

- Syncing `.obsidian` settings, plugins and themes (all dot-folders are skipped).
- End-to-end encryption: the server stores file contents in plain form.
- A UI for browsing and restoring old versions (the history is kept in `vaultsync.db` and the blob folder; after an hour, versions that were replaced within five minutes are removed).
- Per-user accounts: one token grants access to every vault on the server.
- Empty folders are not synced.

## License

[MIT](LICENSE)
