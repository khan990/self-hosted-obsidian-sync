# @vaultsync/headless-client

The headless client: it keeps a plain folder in sync with a vault, using the same engine as the Obsidian plugin, without Obsidian. It is meant for a server-side mirror, for backups, and for machines that have no Obsidian.

## Usage

Run from the repository root. `yarn client` passes its arguments through.

```sh
# Once per folder: sign in. Asks for the password, or reads VAULTSYNC_PASSWORD, and lists your vaults.
yarn client login --url https://sync.example.com --user mira --dir /path/to/folder

# Sync the folder with a vault until interrupted (Ctrl+C stops it cleanly).
yarn client --url https://sync.example.com --vault notes --dir /path/to/folder

# Sign the folder out: revoke the token on the server and delete it locally.
yarn client logout --dir /path/to/folder
```

| Option | Meaning |
| --- | --- |
| `--url` | The server's address. |
| `--user` | Your user name (`login` only). |
| `--vault` | The vault to sync. You must be a member of it. |
| `--dir` | The folder to keep in sync. |
| `--device` | A name for this machine. Default: its host name. |

| Variable | Meaning |
| --- | --- |
| `VAULTSYNC_PASSWORD` | The password for `login`, for use in scripts. Without it, `login` asks. |
| `VAULTSYNC_DEVICE_TOKEN` | A device token to use in place of the saved credentials, where a file is impractical. |
| `VAULTSYNC_URL`, `VAULTSYNC_USER`, `VAULTSYNC_VAULT`, `VAULTSYNC_DIR`, `VAULTSYNC_DEVICE` | The same as the options `--url`, `--user`, `--vault`, `--dir` and `--device`. An option on the command line wins. |

Variables can be set in the environment or in a `.env` file in the folder the client is started from (the repository root, for `yarn client`). With the five option variables in `.env`, `yarn client login` and `yarn client` need no options. See [`.env.example`](../../.env.example).

## Developing

`yarn dev:client <arguments>` runs the client with the same arguments and variables as `yarn client`, and restarts it whenever its source or the compiled `core` changes.

## What it keeps in the folder

Both files live in `.vaultsync/` inside the synced folder. Names starting with a dot are never synced, so neither reaches the server.

| File | Contents |
| --- | --- |
| `credentials.json` | The server address, user name and device token, readable only by you (mode 600). The password is never saved. |
| `state.json` | The engine's sync state. It is a cache: if it is lost, the folder still converges, with more comparing. |

## Things to know

- **It runs straight from TypeScript source** (`src/main.ts`), using Node's type stripping, so it has no build step of its own. It does need `@vaultsync/core` built, which `yarn client` does first.
- **Erasable syntax only.** No decorators, enums or parameter properties.
- **Hidden files and folders are skipped**, in both directions.
- **Files are replaced atomically:** a received file is written to a temporary file and renamed into place.
- **In a vault where you are a reader**, the folder receives changes and sends none. Local edits stay local and are never reverted.
- **It is tested end to end** in [`packages/e2e/test/headless-client.test.ts`](../e2e/test/headless-client.test.ts), which spawns this program against a real server.

```sh
yarn workspace @vaultsync/headless-client typecheck
```
