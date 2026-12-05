// `node esbuild.config.mjs` builds the Obsidian plugin; `node esbuild.config.mjs dashboard` builds the admin dashboard.
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import * as nodePath from 'node:path';
import esbuild from 'esbuild';

async function buildPlugin() {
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
}

/**
 * The dashboard is served under /admin/ by the sync server, so index.html refers to its
 * files with relative URLs, and everything it needs (fonts included) is inside dist/dashboard.
 */
async function buildDashboard() {
  const outdir = 'dist/dashboard';
  // File names carry a content hash: start clean so old builds do not pile up.
  await rm(outdir, { recursive: true, force: true });
  const result = await esbuild.build({
    entryPoints: { main: 'src/dashboard/main.tsx' },
    bundle: true,
    format: 'esm',
    target: 'es2020',
    platform: 'browser',
    jsx: 'automatic',
    minify: true,
    legalComments: 'none',
    define: { 'process.env.NODE_ENV': '"production"' },
    loader: { '.woff2': 'file', '.woff': 'file' },
    outdir,
    entryNames: 'assets/[name]-[hash]',
    assetNames: 'assets/[name]-[hash]',
    metafile: true,
    logLevel: 'info',
  });
  const outputs = Object.keys(result.metafile.outputs).map((file) =>
    nodePath.relative(outdir, file).split(nodePath.sep).join('/'),
  );
  const script = outputs.find((file) => /^assets\/main-[^/]+\.js$/.test(file));
  const style = outputs.find((file) => /^assets\/main-[^/]+\.css$/.test(file));
  if (!script || !style) throw new Error('the dashboard build produced no script or no stylesheet');
  const icon =
    'data:image/svg+xml,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M10 1.5 17.5 6v8L10 18.5 2.5 14V6L10 1.5Z" fill="#23282B"/><path d="M10 6.2 13.6 8.3v4.1L10 14.5l-3.6-2.1V8.3L10 6.2Z" fill="#2F7F73"/></svg>',
    );
  // No inline script: the server's Content-Security-Policy allows scripts from its own origin only.
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>VaultSync</title>
    <link rel="icon" href="${icon}" />
    <link rel="stylesheet" href="./${style}" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./${script}"></script>
  </body>
</html>
`;
  await writeFile(nodePath.join(outdir, 'index.html'), html);
}

if (process.argv[2] === 'dashboard') await buildDashboard();
else await buildPlugin();
