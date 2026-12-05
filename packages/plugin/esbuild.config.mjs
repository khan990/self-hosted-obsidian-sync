// Bundles the plugin into dist/main.js. Run with `yarn build:plugin` from the repository root.
//
// With `--watch` it keeps running and rebuilds on every change (`yarn dev:plugin`).
// With `--install-into=<folder>` each successful build is also copied into that folder,
// which is the plugin's folder inside a vault used for development. This file reads no
// settings itself: the folder is worked out, and checked, by scripts/dev.mjs.
import { copyFile, mkdir, rename, writeFile } from 'node:fs/promises';
import * as nodePath from 'node:path';
import esbuild from 'esbuild';

const watch = process.argv.includes('--watch');
const installInto = process.argv.find((arg) => arg.startsWith('--install-into='))?.slice('--install-into='.length);

const options = {
  entryPoints: ['src/main.ts'],
  bundle: true,
  format: 'cjs',
  target: 'es2020',
  platform: 'browser',
  external: ['obsidian', 'electron', '@codemirror/*', '@lezer/*'],
  outfile: 'dist/main.js',
  logLevel: watch ? 'warning' : 'info',
};

/** Copied to a temporary name and renamed, so Obsidian never loads a half-written file. */
async function install(from, folder, name) {
  const target = nodePath.join(folder, name);
  await copyFile(from, `${target}.tmp`);
  await rename(`${target}.tmp`, target);
}

/**
 * What a finished build leaves behind: the manifest beside the bundle and, for
 * development, both files in the vault's plugin folder. Nothing else in that
 * folder is touched; in particular not data.json or sync-state.json.
 */
async function afterBuild() {
  await copyFile('manifest.json', 'dist/manifest.json');
  if (!installInto) return;
  await mkdir(installInto, { recursive: true });
  await install('dist/main.js', installInto, 'main.js');
  await install('manifest.json', installInto, 'manifest.json');
  // The marker the community "Hot-Reload" plugin looks for. Created once, never rewritten.
  await writeFile(nodePath.join(installInto, '.hotreload'), '', { flag: 'a' });
}

await mkdir('dist', { recursive: true });

if (!watch) {
  await esbuild.build(options);
  await afterBuild();
} else {
  const context = await esbuild.context({
    ...options,
    plugins: [
      {
        name: 'after-build',
        setup(build) {
          build.onEnd(async (result) => {
            // A build that failed leaves the last good one where it is.
            if (result.errors.length > 0) return;
            await afterBuild();
            console.log(installInto ? `plugin rebuilt and installed into ${installInto}` : 'plugin rebuilt');
          });
        },
      },
    ],
  });
  await context.watch();
}
