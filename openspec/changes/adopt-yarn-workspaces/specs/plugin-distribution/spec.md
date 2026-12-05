## MODIFIED Requirements

### Requirement: Plugin build
`yarn build:plugin` SHALL produce `packages/plugin/dist/main.js`, a single bundled file that works on Obsidian desktop and mobile, and SHALL copy the plugin manifest beside it as `packages/plugin/dist/manifest.json`.

#### Scenario: Building
- **WHEN** `yarn build:plugin` is run on a clean checkout after `yarn install`
- **THEN** `packages/plugin/dist/` holds `main.js` and a `manifest.json` identical to `packages/plugin/manifest.json`

#### Scenario: Still one self-contained file
- **WHEN** the built `main.js` is inspected
- **THEN** it imports nothing but `obsidian`, `electron` and the CodeMirror and Lezer modules Obsidian provides, and contains no reference to a workspace package name

### Requirement: One version number everywhere
A release SHALL carry the same version in the root `package.json`, in the `package.json` of every package under `packages/`, and in `packages/plugin/manifest.json`, and `yarn release` SHALL update all of them together.

#### Scenario: Cutting a release
- **WHEN** `yarn release` is run on a repository with new commits
- **THEN** all of those files show the same new version and one commit contains the change

### Requirement: Changelog from commit messages
`yarn release` SHALL add a section for the new version to `CHANGELOG.md`, built from the Conventional Commits made since the previous release.

#### Scenario: A fix and a feature since the last release
- **WHEN** the commits since the last tag include one `fix:` and one `feat:`
- **THEN** the new changelog section lists the fix under "Bug Fixes" and the feature under "Features"
