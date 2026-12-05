// Bundles the plugin into dist/main.js. Run with `yarn build:plugin` from the repository root.
import { copyFile, mkdir } from 'node:fs/promises';
import esbuild from 'esbuild';

await mkdir('dist', { recursive: true });
await esbuild.build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  format: 'cjs',
  target: 'es2020',
  platform: 'browser',
  external: ['obsidian', 'electron', '@codemirror/*', '@lezer/*'],
  outfile: 'dist/main.js',
  logLevel: 'info',
});
await copyFile('manifest.json', 'dist/manifest.json');
