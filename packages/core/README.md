# @vaultsync/core

The code every part of VaultSync shares: the wire protocol, the sync engine that runs on each device, and the HTTP client for signing in. It knows nothing about Obsidian or the server's internals, and depends on no other workspace package.

## Modules

There is no index file. Import each module by its own path, for example `@vaultsync/core/engine`.

| Module | What it holds |
| --- | --- |
| `protocol` | The WebSocket message types (`ClientMsg`, `ServerMsg`, `Head`), the `Role` type, and the validation shared by both sides: `validPath`, `VAULT_RE`, `HASH_RE`. |
| `engine` | `SyncEngine`: connecting, catching up, pushing local changes, merging, conflict copies and the safety rules. |
| `merge` | The line-based three-way merge for `.md`, `.markdown` and `.txt`. |
| `api` | `login`, `logout`, `me`, `listVaults`, `createVault` and `reachable` over HTTP, with `ApiError` for failures. |
| `hash` | `sha256` of a file's bytes. |
| `nodefs` | `NodeFS` and `JsonStateStore`: the engine's two interfaces implemented on a plain folder. Node only. |
| `env` | Settings: reading `.env` and the environment (`loadEnv`), declaring variables in sections (`defineSection`, `text`, `port`, `url`, ...), validating them (`readSection`), and the rules for optional sections. Node only. |
| `settings` | The sections that exist: `serverSection` and `clientSection`. `.env.example` is generated from them. |

The modules are separate so that a browser bundle never pulls in `nodefs`, which uses Node's file system.

## Using the engine

The engine reaches its surroundings through two small interfaces, which is why the same engine serves Obsidian and plain folders:

- `VaultFS`: `list`, `stat`, `read`, `write`, `remove` on vault-relative paths.
- `StateStore`: `load` and `save` of the device's sync state.

```ts
import { SyncEngine } from '@vaultsync/core/engine';
import { JsonStateStore, NodeFS } from '@vaultsync/core/nodefs';

const engine = new SyncEngine({
  url: 'https://sync.example.com',
  token, // a device token from login()
  vault: 'notes',
  device: 'my-laptop',
  fs: new NodeFS('/path/to/folder'),
  store: new JsonStateStore('/path/to/folder/.vaultsync/state.json'),
  onStatus: (status, detail) => console.log(status, detail ?? ''),
});
await engine.start();
engine.notifyLocal('note.md'); // tell it a local file may have changed
```

How the engine decides what to do is described in [ARCHITECTURE.md](../../ARCHITECTURE.md).

## Adding a setting

Declare it in `src/settings.ts`, in the section of the part it configures, then regenerate the example file from the repository root:

```sh
yarn env:check --example > .env.example
```

A test fails when `.env.example` and the declarations differ. A part of the project that not everyone runs gets a section of its own with `optional: true`: `readSection` then returns `null` while none of its variables is set, and the caller sets nothing up.

## Commands

Run from the repository root:

```sh
yarn build:core                          # compile src/ to dist/ (JavaScript and type declarations)
yarn workspace @vaultsync/core typecheck
yarn workspace @vaultsync/core dev       # recompile on every change
```

Every `yarn dev` command at the root watches this package too, since all the others use its compiled output.

## Things to know

- **It is compiled, and everyone uses the compiled output.** The other packages import from `dist/`, so rebuild after changing anything here. The root commands `yarn build`, `yarn test`, `yarn typecheck`, `yarn server` and `yarn client` do that for you.
- **Erasable syntax only.** No decorators, enums or parameter properties, so the source stays runnable by Node as it is.
- **`protocol` is a compatibility surface.** Released plugins and existing servers must keep working with each other, so a change to a message needs a migration plan (see `openspec/specs/sync-protocol`).
- **It is tested through the other packages.** The end-to-end tests in [`packages/e2e`](../e2e) run this engine against a real server.
