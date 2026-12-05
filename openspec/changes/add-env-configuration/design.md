## Context

Variables read today:

| Part | Variable | Read in | Notes |
|---|---|---|---|
| server | `PORT` | `packages/server/src/main.ts` | `Number(...)`, not validated; default 8787 |
| server | `VAULTSYNC_DATA` | same | default `./data` |
| server | `VAULTSYNC_ADMIN_USER`, `VAULTSYNC_ADMIN_PASSWORD` | same | used only while there are no users; length checked later, by the bootstrap |
| server | `VAULTSYNC_TOKEN` | same | no longer used; logged once when set |
| client | `VAULTSYNC_PASSWORD` | `packages/cli/src/main.ts` | for `login` |
| client | `VAULTSYNC_DEVICE_TOKEN` | same | in place of saved credentials |

The dashboard and the plugin read none. The tests pass options directly to `createSyncServer` and read no variables.

`add-hosted-workspaces` (planned, not applied) introduces `VAULTSYNC_WORKSPACE_ORIGIN` on the server and about ten Compose variables, all for a part that is off by default. The owner has asked that such a part is not set up at all when its variables are not provided.

Node 26 has a built-in `.env` parser (`util.parseEnv`) and loader (`process.loadEnvFile`). `packages/core`, `packages/cli` and `packages/plugin` may use only erasable TypeScript syntax.

## Goals / Non-Goals

**Goals:**

- One file to edit, and one committed document listing every variable.
- One declaration of each variable, used for reading, validating, documenting and checking.
- Mistakes are caught at start, all at once, with messages that name the variable.
- A part whose variables are absent costs nothing: no endpoints, no containers, no warnings.
- Nothing about how the server or client is started today stops working.

**Non-Goals:**

- Implementing hosted workspaces, a Compose file, or any optional part. This change provides the mechanism and the two sections that exist today.
- Layered files (`.env.local`, `.env.production`) or one file per package. The owner chose a single root file.
- Variable expansion (`${OTHER}`) inside the file, beyond what Node's parser does.
- Secret storage, encryption of the file, or integration with a secret manager.
- Reloading settings while running. They are read once at start.
- Build-time variables for the dashboard or the plugin.

## Decisions

### D1. One `.env` in the working directory, or the file named by `VAULTSYNC_ENV_FILE`

A process loads `.env` from its current working directory when that file exists. `VAULTSYNC_ENV_FILE` names another file instead, and then the file must exist. The root scripts (`yarn server`, `yarn start`, `yarn client`, `yarn env:check`) run from the repository root, so they pick up the root `.env`.

Parent directories are not searched. A search upwards could pick up an unrelated `.env` (in a home directory, say) and silently configure the server from it.

Consequences: the Docker image contains no `.env` and reads the real environment, as today (`docker run --env-file .env` passes the same file). The tests run from `packages/e2e` or from temporary folders and never see a developer's file.

*Alternative considered:* resolving the repository root from the package's own location. Rejected: an installed or containerised server has no repository root, and "current directory" is the convention people already know from other tools.

### D2. The real environment wins over the file

A variable present in the process environment is never replaced by the file's value. That is how Docker, systemd units and CI pass settings, and it lets one setting be overridden for a single run (`PORT=9000 yarn server`). An empty value in the environment counts as present-but-empty and is treated like any other empty value (D5).

The loader does not mutate `process.env`. It returns a merged map and remembers, per variable, whether the value came from the environment or the file, so that error messages and `yarn env:check` can say where a value came from.

### D3. No dependency: Node's parser, plus a small schema module in core

`packages/core/src/env.ts` (Node-only, like `nodefs`) provides:

- `loadEnv({ cwd, env })`: finds and parses the file with `util.parseEnv`, applies D2, returns the merged values with their sources and the path of the file that was read.
- `defineSection({ name, title, optional, variables })` and the variable kinds `text`, `port`, `integer`, `path`, `url` and `flag`, each with `required`, `default`, `secret` and a one-line `description`.
- `readSection(section, loaded)`: returns the typed values, or the marker that an optional section is off, or throws a `ConfigError` carrying every problem found.
- `describe(sections, loaded)`: the text report used by `yarn env:check`.

`packages/core/src/settings.ts` holds the sections that exist: `serverSection` and `clientSection`. Keeping the declarations in core means the check command, the documentation test (D7) and both programs read the same list, and a later part adds its section in one place.

*Alternative considered:* the `dotenv` package with a validation library such as `zod`. Rejected: two dependencies for about 150 lines, and one of them would have to ship in the server's production install.

### D4. Optional sections: off when untouched, an error when half-filled

A section declared `optional` is **enabled** when at least one of its variables has a non-empty value, and **off** otherwise.

- Off: `readSection` returns `null`. The caller sets nothing up for that part. Nothing is logged at warning level; the start-up summary lists it as off.
- Enabled: every variable in it that is `required` must be present and valid. If one is missing, the start is refused, and the message names the section, the variables that are set and the ones that are missing.

A variable that has a default never enables a section by itself, because defaults are applied only after the enabled-or-off decision. A section can also name one variable as its `switch`; then only that variable decides, and the others are ignored (with one notice) while it is unset. This is for parts like hosted workspaces where a single value (the workspace origin) is the natural switch and stray tuning values should not turn the part on.

Non-optional sections (`server`, `client`) are always read.

*Alternative considered:* an explicit `ENABLE_X=true` flag per part. Rejected as the only mechanism: the owner asked that providing a part's variables is what turns it on, and a separate flag makes "flag on, variables missing" and "variables present, flag off" both possible.

### D5. Validation rules and reporting

- Empty and whitespace-only values count as not set.
- `port`: an integer from 1 to 65535. `integer`: a whole number within the declared bounds. `url`: parses as `http:` or `https:`. `flag`: `true`, `false`, `1`, `0`, `yes`, `no`, `on`, `off`, case-insensitive. `path` and `text`: any non-empty string, with an optional pattern.
- All problems in all sections a process reads are collected and reported together, one line each: `PORT: "80a" is not a port number (1 to 65535) [from .env]`.
- A variable declared `secret` is never echoed: the message says that it is set, its length, and where it came from.
- Unknown variables are ignored. The file may hold settings for other tools (Compose reads the same file).
- Variables that start with `VAULTSYNC_` but are not declared produce one notice naming them, because that is almost always a typo. The retired `VAULTSYNC_TOKEN` keeps its existing message.

A process validates only the sections it uses. An invalid client value does not stop the server.

### D6. The server and the client read through the schema

`packages/server/src/main.ts` calls `loadEnv` and `readSection(serverSection)`, prints the report and exits with status 1 on a `ConfigError`, and otherwise logs one line saying which file was read (its path, never its contents) and which optional sections are on. `createSyncServer(options)` and `ServerOptions` are unchanged: embedding code and the tests still pass options, and read no variables.

The minimum length of the administrator password stays where it is, in the bootstrap, because it applies only while the server has no users; a server with users must start with any or no value there.

`packages/cli/src/main.ts` does the same with `clientSection`, which holds `VAULTSYNC_PASSWORD` and `VAULTSYNC_DEVICE_TOKEN` (both secret, both optional) and new optional defaults for the options: `VAULTSYNC_URL`, `VAULTSYNC_USER`, `VAULTSYNC_VAULT`, `VAULTSYNC_DIR`, `VAULTSYNC_DEVICE`. An option given on the command line wins over its variable.

### D7. `.env.example` is the documentation, and a test keeps it true

`.env.example` at the root lists every declared variable under a heading per section, each with its description, its default, and whether it is required. Required variables without a default are present with an empty value; everything else is commented out, so copying the file and filling in the blanks gives a working configuration with no optional part enabled.

A test compares the file with the schema: every declared variable appears exactly once under its section, and the file names no `VAULTSYNC_` variable that is not declared. The check command can print the same content (`yarn env:check --example`), which is how the file is regenerated.

### D8. `yarn env:check`

`scripts/env-check.mjs` loads the file as a process would, reads every section, and prints: the file read (or that none was found), each section with on or off, each variable with its value (secrets masked) and its source, and any problems. It exits 0 when everything a start would need is valid and 1 otherwise. It starts nothing and writes nothing.

### D9. Keeping the file out of version control and images

`.env` is added to `.gitignore` and `.dockerignore`. When the file read is readable by other users on a POSIX system, the server logs one notice suggesting `chmod 600`, because it usually holds the administrator password. It still starts.

### D10. What `add-hosted-workspaces` changes to use this

Its server switch becomes the `switch` variable of an optional `workspaces` section in `settings.ts`, read with `readSection`; `null` means the workspace module is not registered, which is the behaviour its design already wants. Its Compose variables join the same `.env.example` under that section's heading. Its tasks 1.2 and 3.2 are reworded accordingly; its requirements are not changed by this change.

## Risks / Trade-offs

- [A `.env` left in a directory configures a server started there by accident] → Only the working directory is read (D1), and the start-up line names the file that was read.
- [Someone commits a `.env` with a password] → It is git-ignored from this change on; the README says so; nothing can undo a commit made before.
- [Stricter validation refuses a start that used to work] → The only newly rejected inputs are ones that already misbehaved: a non-numeric or out-of-range `PORT`. Listed in the changelog.
- [The client's new option defaults surprise someone who has `VAULTSYNC_URL` set for another reason] → The names are specific to this project, command-line options win, and the usage text lists the variables.
- [A typo in an optional section's variable leaves the part silently off] → The notice for undeclared `VAULTSYNC_` variables (D5) and `yarn env:check` both surface it.
- [Compose and the server read the same file but parse it slightly differently (quoting, multi-line values)] → `.env.example` uses only plain `NAME=value` lines without quotes, and the README says to keep to that form.

## Migration Plan

Nothing to migrate. Existing ways of starting the server and client keep working. To adopt the file: copy `.env.example` to `.env`, fill in `VAULTSYNC_ADMIN_PASSWORD`, run `yarn env:check`, then start as usual.

**Rollback:** revert the change. A `.env` left behind is then simply not read.

## Open Questions

- None blocking. Whether the planned Compose setup should derive its profiles from which sections are enabled is for `add-hosted-workspaces` to decide.
