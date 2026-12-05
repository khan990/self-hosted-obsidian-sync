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

Requires Node 24 or newer.

```sh
npm ci
VAULTSYNC_TOKEN='a-long-random-secret' VAULTSYNC_DATA=./data PORT=8787 npm run server
```

Or with Docker:

```sh
docker build -t vaultsync .
docker run -d -p 8787:8787 -v vaultsync-data:/data -e VAULTSYNC_TOKEN='a-long-random-secret' vaultsync
```

Put it behind an HTTPS reverse proxy (Caddy, nginx) that forwards WebSocket upgrades; Obsidian mobile requires HTTPS. To back up, copy the data directory.

## Obsidian plugin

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
```

## Not implemented yet

- Syncing `.obsidian` settings, plugins and themes (all dot-folders are skipped).
- End-to-end encryption: the server stores file contents in plain form.
- A UI for browsing and restoring old versions (the history is kept in `vaultsync.db` and the blob folder; after an hour, versions that were replaced within five minutes are removed).
- Per-user accounts: one token grants access to every vault on the server.
- Empty folders are not synced.
