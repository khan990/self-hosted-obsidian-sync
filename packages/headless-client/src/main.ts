// Headless client: keeps a plain folder in sync with a vault on the server.
// Useful for a server-side mirror, backups, or testing without Obsidian.
//
//   login   signs this folder in and saves a device token inside it
//   logout  revokes that token and deletes it
//   (none)  syncs the folder with a vault until interrupted
import { promises as fsp, watch } from 'node:fs';
import { hostname } from 'node:os';
import * as nodePath from 'node:path';
import { parseArgs } from 'node:util';
import { ApiError, listVaults, login, logout } from '@vaultsync/core/api';
import { SyncEngine } from '@vaultsync/core/engine';
import { ConfigError, loadEnv, readSection } from '@vaultsync/core/env';
import { JsonStateStore, NodeFS } from '@vaultsync/core/nodefs';
import { clientSection } from '@vaultsync/core/settings';

const USAGE = `usage:
  node packages/headless-client/src/main.ts login --url <server> --user <name> --dir <folder> [--device <name>]
      sign in and save a device token in <folder>/.vaultsync/credentials.json
      (password from VAULTSYNC_PASSWORD, or asked for)
  node packages/headless-client/src/main.ts --url <server> --vault <name> --dir <folder> [--device <name>]
      sync <folder> with the vault, using the token saved by login or VAULTSYNC_DEVICE_TOKEN
  node packages/headless-client/src/main.ts logout --dir <folder>
      revoke the saved token and delete it

Each option can also be set as a variable, in the environment or in a .env file in the
folder this is started from: VAULTSYNC_URL, VAULTSYNC_USER, VAULTSYNC_VAULT, VAULTSYNC_DIR,
VAULTSYNC_DEVICE. An option on the command line wins.`;

interface Credentials {
  url: string;
  user: string;
  token: string;
}

function usage(): never {
  console.error(USAGE);
  process.exit(1);
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function credentialsFile(dir: string): string {
  return nodePath.join(dir, '.vaultsync', 'credentials.json');
}

async function readCredentials(dir: string): Promise<Credentials | null> {
  try {
    const saved = JSON.parse(await fsp.readFile(credentialsFile(dir), 'utf8')) as Partial<Credentials>;
    if (typeof saved.url !== 'string' || typeof saved.user !== 'string' || typeof saved.token !== 'string') return null;
    if (!saved.token) return null;
    return { url: saved.url, user: saved.user, token: saved.token };
  } catch {
    return null;
  }
}

/** Written so that it is never readable by anyone but the owner, not even for a moment. */
async function saveCredentials(dir: string, credentials: Credentials): Promise<void> {
  const file = credentialsFile(dir);
  await fsp.mkdir(nodePath.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(credentials, null, 2) + '\n', { mode: 0o600 });
  await fsp.chmod(tmp, 0o600);
  await fsp.rename(tmp, file);
}

/** Ask for the password without showing it. Piped input is read as one line. */
function askPassword(): Promise<string> {
  const { stdin, stderr } = process;
  stderr.write('Password: ');
  return new Promise<string>((resolve, reject) => {
    let typed = '';
    const tty = stdin.isTTY;
    if (tty) stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    const finish = (error?: Error): void => {
      stdin.off('data', onData);
      stdin.off('end', onEnd);
      if (tty) {
        stdin.setRawMode(false);
        stderr.write('\n');
      }
      stdin.pause();
      if (error) reject(error);
      else resolve(typed);
    };
    const onEnd = (): void => finish();
    const onData = (chunk: string): void => {
      for (const char of chunk) {
        if (char === '\n' || char === '\r') return finish();
        if (char === '\u0003' || char === '\u0004') return finish(new Error('cancelled'));
        if (char === '\u007f' || char === '\b') typed = typed.slice(0, -1);
        else typed += char;
      }
    };
    stdin.on('data', onData);
    stdin.on('end', onEnd);
    stdin.resume();
  });
}

function platform(): string {
  return process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : process.platform;
}

function describe(err: unknown, url: string): string {
  if (!(err instanceof ApiError)) return err instanceof Error ? err.message : String(err);
  switch (err.kind) {
    case 'unauthorized':
      return 'wrong username or password';
    case 'not-found':
      return 'this server is older than the client; upgrade the server to 0.2';
    case 'throttled':
      return 'too many failed sign-ins; wait a few minutes before trying again';
    case 'network':
      return `the server at ${url} could not be reached`;
    default:
      return err.message;
  }
}

async function runLogin(values: Options): Promise<void> {
  if (!values.url || !values.user || !values.dir) usage();
  const dir = nodePath.resolve(values.dir);
  const url = values.url.trim().replace(/\/+$/, '');
  // Used for the one request below and never written anywhere.
  let password = settings.VAULTSYNC_PASSWORD ?? '';
  if (!password) {
    try {
      password = await askPassword();
    } catch {
      fail('login cancelled');
    }
  }
  if (!password) fail('no password given: set VAULTSYNC_PASSWORD or type it when asked');

  let session;
  try {
    session = await login(url, {
      username: values.user,
      password,
      device: values.device ?? hostname(),
      platform: platform(),
    });
  } catch (err) {
    fail(`login failed: ${describe(err, url)}`);
  }
  await saveCredentials(dir, { url, user: session.user.name, token: session.token });
  console.log(`Signed in to ${url} as ${session.user.name} (device "${session.device}").`);
  console.log(`Token saved in ${credentialsFile(dir)}`);

  try {
    const vaults = await listVaults(url, session.token);
    if (vaults.length === 0) {
      console.log('You are not a member of any vault yet. An administrator can add you to one.');
      return;
    }
    console.log('Vaults you can sync:');
    const width = Math.max(...vaults.map((v) => v.name.length));
    for (const vault of vaults) console.log(`  ${vault.name.padEnd(width)}  ${vault.role}`);
    console.log(`Start syncing with: node packages/headless-client/src/main.ts --url ${url} --vault <name> --dir ${values.dir}`);
  } catch (err) {
    console.error(`The list of vaults could not be read: ${describe(err, url)}`);
  }
}

async function runLogout(values: Options): Promise<void> {
  if (!values.dir) usage();
  const dir = nodePath.resolve(values.dir);
  const saved = await readCredentials(dir);
  if (!saved) {
    // A damaged file holds nothing to revoke, but it should not stay either.
    await fsp.rm(credentialsFile(dir), { force: true });
    console.log(`Not signed in: ${credentialsFile(dir)} holds no token.`);
    return;
  }
  let revoked = true;
  try {
    await logout(saved.url, saved.token);
  } catch (err) {
    // A token the server already refuses needs no revoking.
    revoked = err instanceof ApiError && err.kind === 'unauthorized';
    if (!revoked) {
      console.error(
        `The token could not be revoked on the server (${describe(err, saved.url)}). ` +
          'It stays valid there until an administrator revokes the device.',
      );
    }
  }
  // Deleted whether or not the server could be reached.
  await fsp.rm(credentialsFile(dir), { force: true });
  console.log(revoked ? 'Signed out. The saved token was revoked and deleted.' : 'The saved token was deleted from this folder.');
}

async function runSync(values: Options): Promise<void> {
  if (!values.url || !values.vault || !values.dir) usage();
  const dir = nodePath.resolve(values.dir);
  const token = settings.VAULTSYNC_DEVICE_TOKEN || (await readCredentials(dir))?.token;
  if (!token) usage();

  const engine = new SyncEngine({
    url: values.url,
    token,
    vault: values.vault,
    // Used in the names of conflict copies. The server knows the device by the name given at login.
    device: values.device ?? hostname(),
    fs: new NodeFS(dir),
    store: new JsonStateStore(nodePath.join(dir, '.vaultsync', 'state.json')),
    onStatus: (status, detail) => {
      console.log(`[${status}]${detail ? ` ${detail}` : ''}`);
      if (status === 'error' && /invalid token/i.test(detail ?? '')) {
        console.log('The server no longer accepts this token. Run the login command again.');
      }
    },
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
}

type Options = { url?: string; user?: string; vault?: string; dir?: string; device?: string };

/** Settings come from the environment and from `.env` in the folder the client is started in. */
function readSettings() {
  try {
    return readSection(clientSection, loadEnv());
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    console.error('The client was not started, because of its settings:');
    for (const problem of err.problems) console.error(`  ${problem}`);
    process.exit(1);
  }
}

const settings = readSettings();

let parsed: { values: Options; positionals: string[] };
try {
  parsed = parseArgs({
    options: {
      url: { type: 'string' },
      user: { type: 'string' },
      vault: { type: 'string' },
      dir: { type: 'string' },
      device: { type: 'string' },
    },
    allowPositionals: true,
  });
} catch (err) {
  // An option that does not exist, such as the former --token.
  console.error(err instanceof Error ? err.message : String(err));
  usage();
}

// An option on the command line wins over its variable.
const options: Options = {
  url: parsed.values.url ?? settings.VAULTSYNC_URL,
  user: parsed.values.user ?? settings.VAULTSYNC_USER,
  vault: parsed.values.vault ?? settings.VAULTSYNC_VAULT,
  dir: parsed.values.dir ?? settings.VAULTSYNC_DIR,
  device: parsed.values.device ?? settings.VAULTSYNC_DEVICE,
};

const [command, ...rest] = parsed.positionals;
if (rest.length > 0) usage();
if (command === undefined) await runSync(options);
else if (command === 'login') await runLogin(options);
else if (command === 'logout') await runLogout(options);
else usage();
