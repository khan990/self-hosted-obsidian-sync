import { statSync } from 'node:fs';
import { ConfigError, loadEnv, notices, readSection, sectionProblems } from '@vaultsync/core/env';
import type { Loaded } from '@vaultsync/core/env';
import { alsoKnown, sections, serverSection, workspacesSection } from '@vaultsync/core/settings';
import { createApp } from './server.ts';

const log = (message: string): void => console.log(`${new Date().toISOString()} ${message}`);

/** Settings come from the environment and from `.env` in the folder the server is started in. */
function readSettings() {
  try {
    const loaded = loadEnv();
    // Every mistake at once, whichever part it is in.
    const problems = [serverSection, workspacesSection].flatMap((section) => sectionProblems(section, loaded));
    if (problems.length > 0) throw new ConfigError(problems);
    // Null while VAULTSYNC_WORKSPACE_ORIGIN is not set: that part is then not set up at all.
    return { loaded, settings: readSection(serverSection, loaded), workspaces: readSection(workspacesSection, loaded) };
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    console.error('The server was not started, because of its settings:');
    for (const problem of err.problems) console.error(`  ${problem}`);
    process.exit(1);
  }
}

/** The settings file usually holds the administrator password. */
function warnIfReadableByOthers(loaded: Loaded): void {
  if (!loaded.file || process.platform === 'win32') return;
  try {
    if ((statSync(loaded.file).mode & 0o077) !== 0) {
      log(`${loaded.file} can be read by other users of this machine. Consider: chmod 600 ${loaded.file}`);
    }
  } catch {
    // The file was read a moment ago; if it cannot be examined now, say nothing.
  }
}

// Validated before anything is created: a mistake in the settings leaves no trace on disk.
const { loaded, settings, workspaces } = readSettings();
const port = settings.PORT;
const dataDir = settings.VAULTSYNC_DATA;

// Names the file, never what is in it.
if (loaded.file) log(`settings read from ${loaded.file}`);
warnIfReadableByOthers(loaded);
for (const notice of notices(sections, loaded, alsoKnown)) log(notice);
if (loaded.values.VAULTSYNC_TOKEN) {
  log('VAULTSYNC_TOKEN is set but no longer used: devices sign in with a username and password.');
}
// Used only while the server has no users; ignored afterwards.
const password = settings.VAULTSYNC_ADMIN_PASSWORD;
const admin = password ? { user: settings.VAULTSYNC_ADMIN_USER, password } : undefined;

try {
  const workspaceOrigin = workspaces?.VAULTSYNC_WORKSPACE_ORIGIN;
  const app = await createApp({ dataDir, admin, log, ...(workspaceOrigin ? { workspaceOrigin } : {}) });
  // Close the database and the connections cleanly on SIGINT and SIGTERM.
  app.enableShutdownHooks();
  await app.listen(port);
  console.log(`vaultsync server listening on :${port}, data in ${dataDir}`);
  if (workspaceOrigin) log(`hosted workspaces are on: sign-in for ${workspaceOrigin}`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
