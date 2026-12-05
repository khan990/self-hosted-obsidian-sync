// Bundles the dashboard into dist/. Run with `yarn build:dashboard` from the repository root.
// With `--watch` it keeps running and rebuilds on every change (`yarn dev`).
import { rm, writeFile } from 'node:fs/promises';
import * as nodePath from 'node:path';
import esbuild from 'esbuild';

const watch = process.argv.includes('--watch');

// The dashboard is served under /admin/ by the sync server, so index.html refers to its
// files with relative URLs, and everything it needs (fonts included) is inside dist/.
const outdir = 'dist';

const icon =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M10 1.5 17.5 6v8L10 18.5 2.5 14V6L10 1.5Z" fill="#23282B"/><path d="M10 6.2 13.6 8.3v4.1L10 14.5l-3.6-2.1V8.3L10 6.2Z" fill="#2F7F73"/></svg>',
  );

/** Written after every successful build, because the file names it refers to carry a content hash. */
async function writeIndex(metafile) {
  const outputs = Object.keys(metafile.outputs).map((file) => nodePath.relative(outdir, file).split(nodePath.sep).join('/'));
  const script = outputs.find((file) => /^assets\/main-[^/]+\.js$/.test(file));
  const style = outputs.find((file) => /^assets\/main-[^/]+\.css$/.test(file));
  if (!script || !style) throw new Error('the dashboard build produced no script or no stylesheet');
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

const options = {
  entryPoints: { main: 'src/main.tsx' },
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
  // While watching, esbuild prints its own messages; the line below says when a build is usable.
  logLevel: watch ? 'warning' : 'info',
};

// File names carry a content hash: start clean so old builds do not pile up.
await rm(outdir, { recursive: true, force: true });

if (!watch) {
  const result = await esbuild.build(options);
  await writeIndex(result.metafile);
} else {
  const context = await esbuild.context({
    ...options,
    plugins: [
      {
        name: 'index-html',
        setup(build) {
          build.onEnd(async (result) => {
            if (result.errors.length > 0 || !result.metafile) return;
            await writeIndex(result.metafile);
            console.log('dashboard rebuilt; reload /admin/ to see it');
          });
        },
      },
    ],
  });
  await context.watch();
}
