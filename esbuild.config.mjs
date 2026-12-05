import { copyFile, mkdir } from 'node:fs/promises';
import esbuild from 'esbuild';

await mkdir('dist/plugin', { recursive: true });
await esbuild.build({
  entryPoints: ['src/plugin/main.ts'],
  bundle: true,
  format: 'cjs',
  target: 'es2020',
  platform: 'browser',
  external: ['obsidian', 'electron', '@codemirror/*', '@lezer/*'],
  outfile: 'dist/plugin/main.js',
  logLevel: 'info',
});
await copyFile('src/plugin/manifest.json', 'dist/plugin/manifest.json');
