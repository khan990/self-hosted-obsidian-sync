## Why

Configuration is passed today as environment variables typed on the command line, read in two places (`packages/server/src/main.ts` and `packages/cli/src/main.ts`) with no validation: a mistyped `PORT` becomes `NaN`, and there is no single list of what can be set. The planned hosted workspaces (the real Obsidian app from `linuxserver/obsidian`, streamed to the browser) add a dozen more variables for a part most installations will not run. The project needs one place to write settings, one description of every variable, and a rule that a part whose variables are absent is simply not set up.

## What Changes

- A single `.env` file at the repository root holds the settings for every part. It is git-ignored; a committed `.env.example` documents every variable, grouped by part, with optional parts commented out.
- The server and the headless client load that file when they start. Variables already set in the real environment win over the file, so Docker, systemd and CI keep working unchanged.
- Variables are declared once, in a schema shared through `@vaultsync/core`, grouped into **sections**: `server`, `client`, and later optional ones.
- Values are validated at start. Every problem is reported together, by variable name, and the process exits before doing anything. Secret values are never printed.
- **Optional sections.** A section marked optional is off when none of its variables are set, and nothing belonging to it is set up. When some of its variables are set but a required one is missing, the start is refused with a message naming what is missing, because a half-configured part is a mistake rather than a choice.
- A `yarn env:check` command validates the file and prints which sections are on and off, without starting anything.
- The headless client can take `--url`, `--user`, `--vault`, `--dir` and `--device` from variables, so a folder mirror can be configured entirely from `.env`. Command-line options still win.
- No existing variable is renamed and no default changes. A server or client started exactly as today behaves exactly as today.
- The dashboard and the Obsidian plugin take no environment variables and that does not change: the dashboard is a static page that talks to the server that serves it, and the plugin is configured inside Obsidian.

The hosted workspaces themselves are not part of this change. It delivers the mechanism they plug into: `add-hosted-workspaces` will declare one optional section, and with its variables absent from `.env` neither the server's workspace endpoints nor the `linuxserver/obsidian` containers are set up.

## Capabilities

### New Capabilities
- `environment-configuration`: the `.env` file and where it is looked for, precedence over the real environment, the schema and its sections, validation and error reporting, optional sections, secrets, and the check command.

### Modified Capabilities
- `server-runtime`: the server also takes its settings from the `.env` file and refuses to start on an invalid value.
- `headless-client`: the client also takes its settings from the `.env` file, and its required options may come from variables.

## Impact

- **Shared core** (`packages/core/src`): a new Node-only module `env` (file loading, schema types, validation) and a module `settings` holding the declared sections.
- **Server** (`packages/server/src/main.ts`): reads its settings through the schema instead of `process.env`.
- **Client** (`packages/cli/src/main.ts`): the same, plus defaults for its options from variables.
- **Repository root:** `.env.example` (new, committed), `.env` added to `.gitignore` and `.dockerignore`, a `scripts/env-check.mjs` command and its `env:check` script.
- **Tests** (`packages/e2e`): new tests for loading, precedence, validation and optional sections; the client tests run the client from a temporary folder so a developer's own `.env` cannot leak into them.
- **Dependencies:** none. Node's built-in `.env` parser is used.
- **Docs:** README (configuration section), `packages/server/README.md`, `packages/cli/README.md`, `packages/core/README.md`.
- **Other open changes:** the design and tasks of `add-hosted-workspaces` are updated so that it declares its variables as an optional section and extends the `.env.example` created here, instead of creating its own.
- **Compatibility:** none affected. The wire protocol, the data directory and the plugin are untouched.
