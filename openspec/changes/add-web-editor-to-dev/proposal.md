## Why

The web editor was added after the development commands, so `yarn dev` and `yarn dev:all` do not start it. A developer who runs them finds `/app` answering 404 on the server's port (the editor is only served there once it has been built), and has to know about a separate command, `yarn dev:web`. That command's own server then answers 404 at `http://localhost:3100/`, because the editor lives under `/app/`.

## What Changes

- `yarn dev` also runs the web editor's development server, with hot reload, beside the server and the dashboard. `yarn dev:all` does too. Its lines are prefixed `[web]`.
- The editor in development talks to the server that the same command started, on whatever port that server uses.
- The editor's development server sends its root address to `/app/`, so `http://localhost:3100/` opens the editor instead of a 404.
- When everything is up, the command prints the addresses to open: the dashboard and the editor.
- `yarn dev:web` stays, for running the editor alone against a server that is already running.

Nothing changes in what is built for a release or in how the server serves the built editor.

## Capabilities

### New Capabilities

### Modified Capabilities
- `local-development`: gains the web editor as a part of `yarn dev` and `yarn dev:all`, and the root address of its development server. Added requirements only. (This capability comes from the `add-dev-workflow` change, which is complete but not yet archived, so the requirements here are written as additions to it.)

## Impact

- `scripts/dev.mjs`: a new part, `web`.
- `packages/core/src/settings.ts` and `.env.example`: one new optional setting, `VAULTSYNC_DEV_WEB_PORT`, for the editor's development port.
- Root `package.json`: `dev`, `dev:all` and `dev:web` scripts.
- `packages/web/next.config.mjs`: a redirect that applies in development only.
- `packages/e2e/test/dev/dev.test.ts`: a test for the new part.
- README: the "Developing" section.
- No new dependency; no change to the server, the wire protocol, the data directory or the release builds.
