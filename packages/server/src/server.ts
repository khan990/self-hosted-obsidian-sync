import 'reflect-metadata';
import { existsSync } from 'node:fs';
import type * as http from 'node:http';
import * as nodePath from 'node:path';
import { fileURLToPath } from 'node:url';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { WsAdapter } from '@nestjs/platform-ws';
import { json } from 'express';
import { AppModule } from './app.module.ts';
import { CompactionService } from './compaction/compaction.service.ts';
import type { ServerOptions } from './config/server-config.ts';
import { parseMessage } from './sync/message-parser.ts';

export type { ServerOptions } from './config/server-config.ts';

/** Largest JSON body accepted by the API. Blob uploads are not JSON bodies and have their own limit. */
const MAX_JSON_BYTES = 64 * 1024;

/** The dashboard is one bundle served from this origin; it loads nothing from anywhere else. */
const DASHBOARD_CSP =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; " +
  "connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

/**
 * The web editor: scripts from this origin only. Styles are also set by script (MUI, the drawing
 * canvas), drawings and their fonts are turned into pictures through `blob:` and `data:` addresses,
 * and sync runs over a WebSocket to this same host.
 */
const WEB_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
  "font-src 'self' data:; connect-src 'self' ws: wss: data: blob:; worker-src 'self' blob:; " +
  "object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

/** Largest WebSocket message accepted. Files over 64 KB go through the blob endpoints instead. */
const MAX_WS_MESSAGE_BYTES = 1024 * 1024;

/** Where a package of this repository keeps its build, or null when that package is not installed. */
function built(pkg: string): string | null {
  try {
    return nodePath.join(nodePath.dirname(fileURLToPath(import.meta.resolve(`${pkg}/package.json`))), 'dist');
  } catch {
    return null;
  }
}

/** Build the Nest application, configured but not yet listening. */
export async function createApp(options: ServerOptions): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(options), {
    // Uploads are read as a stream by the blobs controller, with its own size limit.
    bodyParser: false,
    logger: ['error', 'warn'],
    forceCloseConnections: true,
    // A failed start (e.g. no administrator configured) is reported to the caller, not by exiting here.
    abortOnError: false,
  });
  app.disable('x-powered-by');
  app.enableCors({
    origin: '*',
    allowedHeaders: ['Authorization', 'Content-Type'],
    methods: ['GET', 'HEAD', 'PUT', 'POST', 'OPTIONS'],
  });
  // Only under /api: a blob upload must reach its controller unparsed, whatever its content type.
  app.use('/api', json({ limit: MAX_JSON_BYTES }));
  // The workspace sign-in posts JSON too, on the workspace origin, outside /api.
  if (options.workspaceOrigin) app.use('/_vaultsync/session', json({ limit: MAX_JSON_BYTES }));
  const dashboardDir = options.dashboardDir ?? built('@vaultsync/dashboard');
  if (dashboardDir && existsSync(nodePath.join(dashboardDir, 'index.html'))) {
    app.useStaticAssets(dashboardDir, {
      prefix: '/admin/',
      setHeaders: (res) => {
        res.setHeader('Content-Security-Policy', DASHBOARD_CSP);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'no-referrer');
      },
    });
  }
  // The web editor, when it has been built. Without it /app answers 404 and nothing else changes.
  const webDir = options.webDir ?? built('@vaultsync/web');
  if (webDir && existsSync(nodePath.join(webDir, 'index.html'))) {
    app.useStaticAssets(webDir, {
      prefix: '/app/',
      setHeaders: (res) => {
        res.setHeader('Content-Security-Policy', WEB_CSP);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'no-referrer');
      },
    });
  }
  app.useWebSocketAdapter(new WsAdapter(app, { messageParser: parseMessage, maxPayload: MAX_WS_MESSAGE_BYTES }));
  return app;
}

export interface SyncServer {
  /** Not listening yet: call `http.listen(port)`. */
  http: http.Server;
  /** Remove short-lived intermediate versions and the contents only they used. Runs hourly by itself. */
  compact(): Promise<{ versions: number; blobs: number }>;
  close(): Promise<void>;
}

/** The server as a plain object, for embedding and for the tests. */
export async function createSyncServer(options: ServerOptions): Promise<SyncServer> {
  const app = await createApp(options);
  await app.init();
  return {
    http: app.getHttpServer(),
    compact: () => app.get(CompactionService).compact(),
    close: () => app.close(),
  };
}
