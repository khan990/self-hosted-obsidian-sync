# @vaultsync/server

The VaultSync server: a [NestJS](https://nestjs.com) application that serves sync over a WebSocket, file contents and the API over HTTP, and the admin dashboard, all on one port. It keeps everything in one data directory: a SQLite database and a folder of blobs.

Setting up and running a server, the environment variables, Docker and upgrading are covered in the [root README](../../README.md#server). This page is about the code.

## What it serves

| Path | What |
| --- | --- |
| `/ws` | The sync WebSocket: `hello`, `push`, and changes sent to the other devices. |
| `/v/:vault/blob/:hash` | Upload and download of file contents too large for a WebSocket message. |
| `/api/auth/login`, `/api/auth/logout`, `/api/me` | Signing in and out. |
| `/api/vaults` | The vaults the signed-in user can sync, and creating one. |
| `/api/vaults/:vault/clients` | The devices connected to a vault right now. For its members. |
| `/api/vaults/:vault/search?q=` | Notes of the vault whose text contains the query. For its members. |
| `/api/admin/*` | Clients, statistics, users, devices and vault members. Administrators only. |
| `/admin/` | The dashboard, served as static files from `@vaultsync/dashboard`. |
| `/app/` | The web editor, served as static files from `@vaultsync/web`, with its own Content-Security-Policy. |
| `/health` | Answers `ok`. Needs no token. |
| `/_vaultsync/login`, `/_vaultsync/session`, `/_vaultsync/session/logout` | Sign-in page and session for hosted Obsidian. Only with a workspace origin configured; otherwise 404. |
| `/api/workspace/verify` | Asked by the reverse proxy before each request to a workspace. Likewise. |

## Layout

One folder per concern under `src/`, each a NestJS module:

| Folder | What it holds |
| --- | --- |
| `sync/` | The WebSocket gateway, and `RoomsService`, which knows who is connected to which vault. |
| `blobs/` | The blob endpoints. |
| `storage/` | `StoreService` (the SQLite database and its schema upgrades) and `BlobService` (the blob files). |
| `accounts/` | Users and passwords, signed-in devices and their tokens, vault members and roles, and the first-start administrator. |
| `auth/` | The sign-in endpoints, `SignInService` (the one credential check, with the throttle), and the guards `BearerGuard` and `AdminGuard`. |
| `vaults/` | `/api/vaults`, and the clients of one vault. |
| `search/` | `/api/vaults/:vault/search`: reads the vault's current text files; no index, nothing stored. |
| `stats/` | Reading the change and conflict counters. |
| `admin/` | `/api/admin`. |
| `compaction/` | Hourly removal of short-lived old versions. |
| `config/` | `ServerConfig`, the settings, injectable everywhere. |
| `health/` | `/health`. |
| `workspace/` | Hosted Obsidian: the sign-in page, the cookie session and the proxy's check. Registered only when `workspaceOrigin` is set. |

`main.ts` is the process entry point: it reads its settings from the environment and from `.env` (through `serverSection` in `@vaultsync/core/settings`), refuses to start when one is invalid, and starts listening. `server.ts` builds the application and is what other code imports. To add a feature, add a folder with its own module and list it in `app.module.ts`.

## Embedding

The package's one export is the server as a plain object, which is how the tests start it:

```ts
import { createSyncServer } from '@vaultsync/server';

const server = await createSyncServer({
  dataDir: './data',
  admin: { user: 'admin', password: 'at-least-12-characters' }, // used only while there are no users
});
server.http.listen(8787);
// later: await server.compact(); await server.close();
```

## Commands

Run from the repository root:

```sh
yarn build:server   # compile core, then this package, to dist/
yarn server         # build, then start
yarn start          # start an already built server
yarn dev            # with the dashboard: recompile and restart on every change
yarn workspace @vaultsync/server typecheck
```

## Developing

`yarn dev` from the repository root compiles `core` and this package in watch mode and runs the server under `node --watch`, which restarts it whenever a compiled file it loaded changes, including `core`'s. To watch this package alone, run `yarn workspace @vaultsync/server dev` (the compiler) and `yarn workspace @vaultsync/server dev:run` (the server) in two terminals.

NestJS's own `nest start --watch` is not used: it needs `@nestjs/cli`, and it would not see changes in `core`.

## Things to know

- **Only `main.ts` reads variables.** `createSyncServer(options)` takes everything as options and looks at neither the environment nor a `.env`, which is what keeps the tests independent of the machine they run on. A new setting is declared in `packages/core/src/settings.ts`, read in `main.ts`, and passed down as an option.
- **It must be compiled before it runs.** NestJS uses decorators, which Node cannot run from TypeScript source. This is the only package allowed to use them.
- **The data directory is a compatibility surface.** Schema upgrades in `StoreService` only add tables and nullable columns, so an older release can still open a newer database (see `openspec/specs/version-store`).
- **JSON bodies are parsed only under `/api`.** A blob upload must reach its controller unparsed, whatever content type it claims.
- **The dashboard and the web editor are optional at run time.** The server looks for the `dist` folders of `@vaultsync/dashboard` and `@vaultsync/web`; when one is missing, `/admin` or `/app` answers 404 and everything else works.
- **Four kinds of token.** `device` (no expiry), `web` (a dashboard session, twelve hours), `editor` (a web editor session: twelve hours, and may join vaults and push like a device) and `workspace` (a hosted-Obsidian cookie, never accepted as a bearer token).
- **Production needs little.** `yarn workspaces focus @vaultsync/server --production` installs only this package's run-time dependencies, which is what the Docker image does.
