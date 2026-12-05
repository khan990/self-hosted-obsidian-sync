# @vaultsync/e2e

The end-to-end tests. Each test starts a real server on a free port with a temporary data directory, signs simulated devices in, and lets them sync temporary folders. Nothing is mocked: the server, the engine and the client are the code that ships.

## Running

From the repository root:

```sh
yarn test                                   # build what is needed, then run everything
yarn workspace @vaultsync/e2e typecheck
```

To run one file or one test, build first (`yarn build:server`), then from this folder:

```sh
node --test test/sync.test.ts
node --test --test-name-pattern="reader" test/*.test.ts
```

`yarn test` runs in two steps: everything in `test/` side by side, then `test/dev/` by itself (`yarn workspace @vaultsync/e2e test:dev`). The development tests start compilers in watch mode, which rewrite the compiled output the other tests import, so they must not run at the same time.

The tests import the compiled server and core, so a change in either needs a rebuild before the tests see it. `yarn test` does that.

## What is covered

| File | Covers |
| --- | --- |
| `test/sync.test.ts` | Sync itself: live propagation, binary files, late joiners, offline merges, conflict copies, delete against edit, a wiped server, the mass-deletion pause, typing latency, compaction, and the blob endpoints. |
| `test/accounts.test.ts` | Accounts: the first-start administrator, sign-in and its throttle, device tokens, revocation and expiry, explicit vaults, roles, attribution, the change counters, the admin API, and an upgrade of a 0.1 data directory. |
| `test/headless-client.test.ts` | The headless client, spawned as a real process: `login`, `logout`, syncing, and its error cases. |
| `test/plugin.test.ts` | The plugin's modules that do not need Obsidian: settings and their migration, the join decision, wording, and the activity counters. |
| `test/remote-vault.test.ts` | The remote vault client (what the web editor works through) beside engine devices: listing, reading, writing, merging, conflict copies, create, rename, delete, readers, reconnecting. |
| `test/editor-api.test.ts` | What the server adds for the web editor: editor sessions, the clients of a vault, content search, and serving the built editor with its policy. |
| `test/workspace.test.ts` | Hosted Obsidian, server side: the switch, the sign-in page, the cookie session, the proxy's check, sign-out, and that the cookie opens nothing else. |
| `test/hosted.test.ts` | Hosted Obsidian, deployment side: the `yarn hosted:users` generator, the Compose files against the declared settings, the Caddyfile's order of steps. Starts no container. |
| `test/env.test.ts` | Settings: the `.env` loader and the schema, the real server and client processes started in a folder with a settings file, `.env.example` and `yarn env:check`. |
| `test/dev/dev.test.ts` | The development commands (`yarn dev` and friends): start, restart on change, clean stop, and installing the plugin into a development vault. |
| `test/helpers.ts` | The shared harness. Not a test file. |

Not covered: anything that needs Obsidian to run, which is the plugin's dialogs, settings tab and vault adapter, and the dashboard's pages.

## Writing a test

`createHarness()` gives a temporary folder and helpers, and cleans up after itself:

```ts
import { after, before, test } from 'node:test';
import { createHarness, waitFor } from './helpers.ts';
import type { Harness } from './helpers.ts';

let h: Harness;
let url: string;
before(async () => {
  h = await createHarness();
  ({ url } = await h.startServer('server'));
});
after(() => h.cleanup());

test('a note reaches the other device', async () => {
  const a = await h.device('a', 'my-vault', url); // signs in, joins the vault, starts syncing
  const b = await h.device('b', 'my-vault', url);
  await a.write('note.md', 'hello\n');
  await waitFor('b has the note', async () => (await b.read('note.md')) === 'hello\n');
});
```

- `h.device(name, vault, url, { user, role })` creates the user and the membership as needed. The default user is `tester`, as an editor.
- `h.signIn`, `h.grant` and `h.adminToken` do those steps one at a time, and `api(url, method, path, token, body)` makes a raw API call.
- Use a vault name of your own in each test. All tests in a file share one server, so a shared vault would make them depend on each other.
- Wait with `waitFor`, not with fixed delays, except where a test has to show that something did not happen.

## Things to know

- **A change to sync behaviour needs a test here.** That is a project rule (see [AGENTS.md](../../AGENTS.md)).
- **This is the only package that may depend on the server, the plugin and the client.** It imports them by package name, like any other consumer would.
- **Tests run from TypeScript source** with Node's built-in test runner and type stripping. There is no test framework to install.
