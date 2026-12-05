import { createApp } from './server.ts';

const port = Number(process.env.PORT ?? 8787);
const dataDir = process.env.VAULTSYNC_DATA ?? './data';
const log = (message: string): void => console.log(`${new Date().toISOString()} ${message}`);

if (process.env.VAULTSYNC_TOKEN) {
  log('VAULTSYNC_TOKEN is set but no longer used: devices sign in with a username and password.');
}
// Used only while the server has no users; ignored afterwards.
const password = process.env.VAULTSYNC_ADMIN_PASSWORD;
const admin = password ? { user: process.env.VAULTSYNC_ADMIN_USER || 'admin', password } : undefined;

try {
  const app = await createApp({ dataDir, admin, log });
  // Close the database and the connections cleanly on SIGINT and SIGTERM.
  app.enableShutdownHooks();
  await app.listen(port);
  console.log(`vaultsync server listening on :${port}, data in ${dataDir}`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
