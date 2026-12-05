// Headless client: keeps a plain folder in sync with a vault on the server.
// Useful for a server-side mirror, backups, or testing without Obsidian.
import { watch } from 'node:fs';
import { hostname } from 'node:os';
import * as nodePath from 'node:path';
import { parseArgs } from 'node:util';
import { SyncEngine } from '../core/engine.ts';
import { JsonStateStore, NodeFS } from '../core/nodefs.ts';

const { values } = parseArgs({
  options: {
    url: { type: 'string' },
    vault: { type: 'string' },
    dir: { type: 'string' },
    device: { type: 'string' },
    token: { type: 'string' },
  },
});
const token = values.token ?? process.env.VAULTSYNC_TOKEN;
if (!values.url || !values.vault || !values.dir || !token) {
  console.error('usage: VAULTSYNC_TOKEN=... node src/cli/main.ts --url <server> --vault <name> --dir <folder> [--device <name>]');
  process.exit(1);
}

const dir = nodePath.resolve(values.dir);
const engine = new SyncEngine({
  url: values.url,
  token,
  vault: values.vault,
  device: values.device ?? hostname(),
  fs: new NodeFS(dir),
  store: new JsonStateStore(nodePath.join(dir, '.vaultsync', 'state.json')),
  onStatus: (status, detail) => console.log(`[${status}]${detail ? ` ${detail}` : ''}`),
  log: (message) => console.log(message),
});
await engine.start();

watch(dir, { recursive: true }, (_event, filename) => {
  if (filename) engine.notifyLocal(filename.split(nodePath.sep).join('/'));
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    engine.stop().then(() => process.exit(0));
  });
}
