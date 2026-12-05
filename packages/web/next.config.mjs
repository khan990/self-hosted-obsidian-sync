// The editor is built into plain files (`dist/`) that the VaultSync server
// serves under /app. There is no Next.js server in production.
//
// It uses the Pages Router and the webpack build on purpose: together they
// emit no inline script, so the server can serve the editor with a
// Content-Security-Policy that allows scripts from its own origin only.

/** @type {(phase: string) => import('next').NextConfig} */
const config = (phase) => {
  const development = phase === 'phase-development-server';
  return {
    // `yarn dev:web` runs Next's own development server instead of exporting.
    ...(development ? {} : { output: 'export' }),
    basePath: '/app',
    // Every page is a folder with an index.html, which any static file server can serve.
    trailingSlash: true,
    distDir: development ? '.next' : 'dist',
    reactStrictMode: true,
    images: { unoptimized: true },
    // The shared theme is TypeScript source.
    transpilePackages: ['@vaultsync/ui'],
    env: {
      // Built: the server that serves the editor is the server it talks to. In development the
      // editor runs on its own port and talks to a VaultSync server started with `yarn dev`.
      NEXT_PUBLIC_VAULTSYNC_SERVER: development ? (process.env.VAULTSYNC_DEV_SERVER ?? 'http://localhost:8787') : '',
    },
  };
};

export default config;
