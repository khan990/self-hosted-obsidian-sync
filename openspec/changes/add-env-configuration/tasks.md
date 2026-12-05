## 1. Loading and the schema (core)

- [x] 1.1 Add `packages/core/src/env.ts`: `loadEnv` (the `.env` in the working directory or the file named by `VAULTSYNC_ENV_FILE`, parsed with Node's `util.parseEnv`, the environment winning, each value remembering its source, `process.env` left untouched)
- [x] 1.2 In the same module add `defineSection` and the variable kinds `text`, `port`, `integer`, `path`, `url` and `flag` with `required`, `default`, `secret` and `description`, and `readSection`, which returns typed values, or `null` for an optional section that is off, or throws a `ConfigError` holding every problem
- [x] 1.3 Implement the optional-section rules: on when any variable is set, or by the `switch` variable when one is named; defaults never switch a section on; a missing required variable in a section that is on is an error naming the section
- [x] 1.4 Add the notice for undeclared `VAULTSYNC_` variables, masking of secret values in every message, and `describe`, the report used by the check command
- [x] 1.5 Add `packages/core/src/settings.ts` with `serverSection` (`PORT`, `VAULTSYNC_DATA`, `VAULTSYNC_ADMIN_USER`, `VAULTSYNC_ADMIN_PASSWORD`) and `clientSection` (`VAULTSYNC_URL`, `VAULTSYNC_USER`, `VAULTSYNC_VAULT`, `VAULTSYNC_DIR`, `VAULTSYNC_DEVICE`, `VAULTSYNC_PASSWORD`, `VAULTSYNC_DEVICE_TOKEN`)
- [x] 1.6 Tests in `packages/e2e/test/env.test.ts` for the module: file found, no file, parent not searched, named file missing, environment wins, empty value, each kind's validation, several problems at once, secrets masked, and every optional-section scenario (using a section defined in the test)

## 2. Server

- [x] 2.1 Make `packages/server/src/main.ts` read its settings with `loadEnv` and `readSection(serverSection)`, print the problems and exit with status 1 on a `ConfigError` before creating anything, and log which file was read and which optional sections are on
- [x] 2.2 Log one notice when the file that was read is readable by other users
- [x] 2.3 Tests that start the real server process from a temporary directory: settings from `.env`, the environment overriding it, `PORT=80a` and `PORT=99999` refused without creating the data directory, a misspelt `VAULTSYNC_` variable noticed, no value from the file in the log, and `createSyncServer` unaffected by variables and by a `.env`

## 3. Headless client

- [x] 3.1 Make `packages/cli/src/main.ts` read `clientSection`, use the variables as defaults for `--url`, `--user`, `--vault`, `--dir` and `--device` with command-line options winning, and list the variables in the usage text
- [x] 3.2 Run the existing client tests from a temporary working directory, so a `.env` at the repository root cannot affect them, and confirm they pass unchanged otherwise
- [x] 3.3 Tests: `login` and a sync run configured entirely from a `.env`, an option beating its variable, and the usage shown when a value is missing from both

## 4. Example file and check command

- [x] 4.1 Add `scripts/env-check.mjs` and the root script `env:check`: the report, exit status 0 or 1, and `--example` printing the example file from the schema
- [x] 4.2 Generate and commit `.env.example`; add `.env` to `.gitignore` and `.dockerignore`
- [x] 4.3 Tests: `.env.example` matches the schema in both directions; copying it and filling in the administrator password gives a server that starts with every optional section off; the check command's output for valid and invalid files, with no secret in it
- [x] 4.4 Confirm the dashboard and plugin builds are byte-identical with and without a `.env` at the root

## 5. Docs and the dependent change

- [x] 5.1 README: a "Configuration" section (copy `.env.example`, `yarn env:check`, precedence, `docker run --env-file .env`, keep to plain `NAME=value` lines) and the variable tables pointing at `.env.example`; update `packages/server/README.md`, `packages/cli/README.md` and `packages/core/README.md`
- [x] 5.2 Update the design and tasks of `add-hosted-workspaces` so that it declares an optional `workspaces` section with `VAULTSYNC_WORKSPACE_ORIGIN` as its switch and extends the `.env.example` from this change, without changing its requirements
- [x] 5.3 Run `yarn typecheck`, `yarn test` and `openspec validate --all --strict`
