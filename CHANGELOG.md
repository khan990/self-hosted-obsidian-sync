# Changelog

All notable changes to this project will be documented in this file. See [standard-version](https://github.com/conventional-changelog/standard-version) for commit guidelines.

### [0.2.1](https://github.com/khan990/self-hosted-obsidian-sync/compare/0.2.0...0.2.1) (2026-12-05)


### Features

* a web editor at /app for notes and Excalidraw drawings ([dd7d5e2](https://github.com/khan990/self-hosted-obsidian-sync/commit/dd7d5e2dd1132264dd56e17f170db18f51b67760))
* Obsidian in the browser as an optional Compose profile ([a8f868d](https://github.com/khan990/self-hosted-obsidian-sync/commit/a8f868d29cd1ce8a84e9a407cb8487c65c084ab4))


### Miscellaneous Chores

* initialize Obsidian docs-vault with configuration, plugins, themes, and views ([b1adaf6](https://github.com/khan990/self-hosted-obsidian-sync/commit/b1adaf6ae4395f6421fb8c776634138d7cd6603d))
* remove a trial script that was committed by mistake ([bdbca49](https://github.com/khan990/self-hosted-obsidian-sync/commit/bdbca49435cdbf79c50db428b1a0e72f6eccc68d))
* update obsidian workspace config, plugins, and minimal theme settings ([c03017f](https://github.com/khan990/self-hosted-obsidian-sync/commit/c03017f261034b7388d183898c68c70eab93bd84))


### Code Refactoring

* improve background timer reliability and add web editor to dev workflow ([1b11596](https://github.com/khan990/self-hosted-obsidian-sync/commit/1b115969d0f082305eeb71d2694a445f0fa4fe3b))


### Documentation

* add documentation, architecture guide, and setup instructions to docs-vault ([8cbd48d](https://github.com/khan990/self-hosted-obsidian-sync/commit/8cbd48d0c85f7a349d916b36ea1d480957d1258e))
* add UI design assets and task documentation notes ([498bf0e](https://github.com/khan990/self-hosted-obsidian-sync/commit/498bf0ef35f8d6ae498f89d0bd4293a20230967e))
* add web editor to local development environment and dev scripts ([06fdca4](https://github.com/khan990/self-hosted-obsidian-sync/commit/06fdca4884bba67e13a4bf3161a084f60087c8bd))

## [0.2.0](https://github.com/khan990/self-hosted-obsidian-sync/compare/0.1.1...0.2.0) (2026-12-05)


### ⚠ BREAKING CHANGES

* the package folder and name changed; run yarn install.

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
* use yarn instead of npm. The plugin is built to
packages/plugin/dist and the server to packages/server/dist.

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
* **plugin:** the plugin and the headless client no longer accept the shared server token; each device signs in.

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
* VAULTSYNC_TOKEN no longer grants access. Start the
server with VAULTSYNC_ADMIN_PASSWORD, create users, and sign every
device in again. hello no longer creates a vault.

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>

### Features

* **dashboard:** add the admin dashboard served at /admin ([6f95dcf](https://github.com/khan990/self-hosted-obsidian-sync/commit/6f95dcffbf3071cca75dceff79f7ded184be107b))
* development commands that follow edits (yarn dev) ([ee791fd](https://github.com/khan990/self-hosted-obsidian-sync/commit/ee791fd99afdae94bd1876db08f445b67002ae71))
* **plugin:** sign-in flow, vault picker and CLI login ([97a953c](https://github.com/khan990/self-hosted-obsidian-sync/commit/97a953ccc3db58ed1475ee8e1e09111dc451a6b2))
* settings from a .env file, declared once and checked at start ([8e2734e](https://github.com/khan990/self-hosted-obsidian-sync/commit/8e2734e7d4e9e78256ee30fe809ed2da6e011d3d))
* user accounts, device tokens, vault roles and the admin API ([b964c79](https://github.com/khan990/self-hosted-obsidian-sync/commit/b964c79382d92801669b7c5bd07afcfb0c21cc37))


### Bug Fixes

* **docker:** make the data volume writable by the server's user ([fdf0aeb](https://github.com/khan990/self-hosted-obsidian-sync/commit/fdf0aeb6c8de18f2f7e2d31de35e4dc23acf5feb))


### Build System

* restructure the repository into Yarn workspaces ([089af76](https://github.com/khan990/self-hosted-obsidian-sync/commit/089af76d7314fef6464157548acc6bca7c4511ef))
* switch from npm to Yarn 4 ([5023123](https://github.com/khan990/self-hosted-obsidian-sync/commit/50231235f9b15050ee977d3c942f8a3c8483e875))


### Documentation

* add comprehensive READMEs for core packages and workspace modules ([fd9b17e](https://github.com/khan990/self-hosted-obsidian-sync/commit/fd9b17e4edb30ba3fe3a9b8ad709b2b3037cb662))
* add OpenSpec workflow agents, skills, and configuration specs ([fd4e7bc](https://github.com/khan990/self-hosted-obsidian-sync/commit/fd4e7bc8550a1f2bf1b0754fafd34b3028e459f0))
* add OpenSpec-first rule and the add-user-accounts change ([6c0002b](https://github.com/khan990/self-hosted-obsidian-sync/commit/6c0002b07295f49e52c7b99b69d38644facba25f))
* add the add-dev-workflow change ([4849d7c](https://github.com/khan990/self-hosted-obsidian-sync/commit/4849d7c3e397a1b3a3136fd351428d81316c8bf7))
* add the add-env-configuration change ([87f4a0d](https://github.com/khan990/self-hosted-obsidian-sync/commit/87f4a0d524f1f780d3d3707fe4302d2f6eabdd2f))
* add the add-hosted-workspaces change ([85969c1](https://github.com/khan990/self-hosted-obsidian-sync/commit/85969c191a12034ecb0093995619553592c61781))
* add the adopt-yarn-workspaces change ([7b0cc81](https://github.com/khan990/self-hosted-obsidian-sync/commit/7b0cc81210b129fee29d6ab9bc912f660616a014))
* describe accounts, the dashboard and the upgrade from 0.1 ([9d03d4c](https://github.com/khan990/self-hosted-obsidian-sync/commit/9d03d4c895004de63490017122c0130c871a04f7))
* **openspec:** tick the finished adopt-yarn-workspaces tasks ([b11fc43](https://github.com/khan990/self-hosted-obsidian-sync/commit/b11fc433ab115252ca5389e2e7c38c11fd8c6903))
* **specs:** sync the add-user-accounts deltas into the main specs ([eda4e1b](https://github.com/khan990/self-hosted-obsidian-sync/commit/eda4e1b4a1e7397649eb7ebad6f499d93663dc1d))
* **specs:** sync the adopt-yarn-workspaces and add-env-configuration deltas into the main specs ([eabf3af](https://github.com/khan990/self-hosted-obsidian-sync/commit/eabf3af2ed0608cee719d535745a6ec3ae728b78))


### Code Refactoring

* migrate server to NestJS architecture ([85966f7](https://github.com/khan990/self-hosted-obsidian-sync/commit/85966f754342c8b65d763cacf4cccfde98ed33a3))
* rename the cli package to headless-client ([f9c78be](https://github.com/khan990/self-hosted-obsidian-sync/commit/f9c78bedc0b328ca55745f7cd7d5cd682eea4e1b))


### Miscellaneous Chores

* add distribution build artifacts and openspec skills configuration ([73942d7](https://github.com/khan990/self-hosted-obsidian-sync/commit/73942d7cb8d0831dfe6882af60e4d9a764066c08))
* ignore tmp directory in gitignore ([ec5205b](https://github.com/khan990/self-hosted-obsidian-sync/commit/ec5205bf53447e250bf2be0a2530035589d92452))

### 0.1.1 (2026-12-05)


### Features

* add LICENSE file and update package.json with license information ([2dfe600](https://github.com/khan990/self-hosted-obsidian-sync/commit/2dfe600751b353ffb8a8861269b7a784856eb961))
* add VaultSync server and client synchronization functionality ([97a2205](https://github.com/khan990/self-hosted-obsidian-sync/commit/97a2205d0dbc1afe819f54b197404075339aaebf))


### Documentation

* update README with BRAT installation and release publishing instructions ([a009146](https://github.com/khan990/self-hosted-obsidian-sync/commit/a0091467c3e105631de8b5de0bbb5fcbf66266ef))


### Miscellaneous Chores

* add standard-version configuration and release workflow for automated changelogs ([660feb7](https://github.com/khan990/self-hosted-obsidian-sync/commit/660feb77c7408750a390f2fb2c40ac2af8912148))
