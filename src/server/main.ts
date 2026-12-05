import { createApp } from './server.ts';

const token = process.env.VAULTSYNC_TOKEN ?? '';
if (token.length < 16) {
  console.error('Set VAULTSYNC_TOKEN to a secret of at least 16 characters.');
  process.exit(1);
}
const port = Number(process.env.PORT ?? 8787);
const dataDir = process.env.VAULTSYNC_DATA ?? './data';

const app = await createApp({
  dataDir,
  token,
  log: (message) => console.log(`${new Date().toISOString()} ${message}`),
});
// Close the database and the connections cleanly on SIGINT and SIGTERM.
app.enableShutdownHooks();
await app.listen(port);
console.log(`vaultsync server listening on :${port}, data in ${dataDir}`);
