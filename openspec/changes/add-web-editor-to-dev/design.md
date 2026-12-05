## Context

`scripts/dev.mjs` runs named parts (`server`, `dashboard`, `plugin`, `client`), each a long-running process whose output it prefixes and whose exit it watches. `yarn dev` is `server dashboard`; `yarn dev:all` adds `plugin`. The web editor (`packages/web`, Next.js) came later and has only `yarn dev:web`, which runs `next dev --webpack --port 3100` on its own.

Observed on the owner's machine: with `yarn dev:web` running, `http://localhost:3100/app/` answers 200 and `http://localhost:3100/` answers 404, because the application has `basePath: '/app'`. `http://localhost:8787/app/` answers 404 because the server serves the editor only from a build (`packages/web/dist`), which `yarn dev` does not make.

## Goals / Non-Goals

**Goals:**
- One command gives a developer everything with a user interface: the server, the dashboard and the editor.
- The address a developer is likely to type first, the port's root, leads to the editor.

**Non-Goals:**
- Serving the editor with hot reload on the server's own port. The built editor is served at `/app` there; in development it has its own port.
- Rebuilding `packages/web/dist` while `yarn dev` runs. `/app` on the server's port keeps showing the last build, or 404 when there is none.

## Decisions

### D1. A `web` part in `scripts/dev.mjs`

The part runs `copy-assets.mjs` once (Excalidraw's fonts into `public/`), then Next's development server through `node` with Next's own command-line entry, in `packages/web`, so that it is one child process that `dev.mjs` can stop like the others. `dev` becomes `server dashboard web`, `dev:all` becomes `server dashboard web plugin`, and `dev:web` becomes `node scripts/dev.mjs web`.

*Alternative considered:* leaving `dev:web` as a separate `yarn workspace … dev`. Rejected: its output would not be prefixed and it would not stop with the rest.

### D2. The editor is told where the server is

`dev.mjs` already reads the server's settings. It passes `VAULTSYNC_DEV_SERVER=http://localhost:<PORT>` to the editor's process, which `next.config.mjs` already turns into the address the editor calls. With `web` alone, the same setting is read and the default port applies.

### D3. The root redirect, in development only

`next.config.mjs` adds, for the development phase only, a redirect from `/` to `/app/` with `basePath: false`. The export has no server of its own and is not affected.

### D4. Development is not the release build for this part

The requirement "The same builds as a release" was written for the compilers of the server, core and dashboard. Hot reload needs Next's development server, which is not the export. This is the one stated exception; `yarn build:web` remains the release build and is what the tests of the served editor use. No dependency is added.

### D5. The addresses are printed once

After the server reports that it is listening and the editor reports that it is ready, `dev.mjs` prints one line with both addresses, prefixed `[dev]`.

### D6. The editor's development port is a setting

`VAULTSYNC_DEV_WEB_PORT`, default 3100, is read by `dev.mjs` from the environment and `.env`. It is needed for the tests, which must not collide with a developer's own running session, and is useful to anyone whose port 3100 is taken. It is declared with the other settings so that `.env.example` and `yarn env:check` know it. Because the existing `development` section switches plugin development on when any of its variables is set, the variable goes in a section of its own that is always on and has no required value.

### D7. A taken port ends the command

Next exits when its port is in use; `dev.mjs` already ends the session with the status of a part that exits by itself. The message is made explicit before starting: the port is probed first, and a taken port is reported by name.

## Risks / Trade-offs

- [Next's development server takes a few hundred megabytes of memory and some seconds to start] → It is part of `yarn dev` because the editor is now part of the product; `node scripts/dev.mjs server dashboard` still runs without it.
- [The test for this part starts a real Next development server and is slow] → One test, in the serial `test:dev` group, with a generous timeout.
- [`local-development` is not in `openspec/specs/` yet] → Archive `add-dev-workflow` before, or together with, this change.
