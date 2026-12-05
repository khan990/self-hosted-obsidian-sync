// Trial only (deleted afterwards): acts as the device "mira-iphone" on the seeded server.
import { RemoteVault } from '@vaultsync/core/remote-vault';

const [url, action, path, arg] = process.argv.slice(2);
const login = await fetch(`${url}/api/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'mira', password: 'trial-password-0123', device: 'mira-iphone', platform: 'ios' }),
});
const { token } = await login.json();
const vault = new RemoteVault({ url, token, vault: 'research', device: 'mira-iphone' });
await vault.start();
const read = await vault.read(path);
const text = new TextDecoder().decode(read.data);
if (action === 'show') console.log(text);
if (action === 'append-first') {
  // Changes the first paragraph, far from where the browser's cursor is.
  const next = text.replace('are in. ', `are in. ${arg} `);
  console.log((await vault.write(path, new TextEncoder().encode(next), read.hash)).kind);
}
if (action === 'list') console.log(vault.files().map((f) => f.path).join('\n'));
vault.stop();
