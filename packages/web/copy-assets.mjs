// Excalidraw loads its fonts when a drawing needs them. They are copied into
// `public/excalidraw/` before a build, so the editor serves them itself and
// asks no other server for anything.

import { cpSync, existsSync, rmSync } from 'node:fs';
import * as nodePath from 'node:path';
import { fileURLToPath } from 'node:url';

const here = nodePath.dirname(fileURLToPath(import.meta.url));
// The package exports neither its package.json nor its fonts: they are next to its entry file.
const prod = nodePath.dirname(fileURLToPath(import.meta.resolve('@excalidraw/excalidraw')));
const fonts = nodePath.join(prod, 'fonts');
if (!existsSync(fonts)) {
  console.error(`@excalidraw/excalidraw has no fonts at ${fonts}: its layout changed, and this script must follow.`);
  process.exit(1);
}
const target = nodePath.join(here, 'public', 'excalidraw');
rmSync(target, { recursive: true, force: true });
cpSync(fonts, nodePath.join(target, 'fonts'), { recursive: true });
