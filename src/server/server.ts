import 'reflect-metadata';
import type * as http from 'node:http';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { WsAdapter } from '@nestjs/platform-ws';
import { AppModule } from './app.module.ts';
import { CompactionService } from './compaction/compaction.service.ts';
import type { ServerOptions } from './config/server-config.ts';
import { parseMessage } from './sync/message-parser.ts';

export type { ServerOptions } from './config/server-config.ts';

/** Largest WebSocket message accepted. Files over 64 KB go through the blob endpoints instead. */
const MAX_WS_MESSAGE_BYTES = 1024 * 1024;

/** Build the Nest application, configured but not yet listening. */
export async function createApp(options: ServerOptions): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(options), {
    // Uploads are read as a stream by the blobs controller, with its own size limit.
    bodyParser: false,
    logger: ['error', 'warn'],
    forceCloseConnections: true,
  });
  app.disable('x-powered-by');
  app.enableCors({
    origin: '*',
    allowedHeaders: ['Authorization', 'Content-Type'],
    methods: ['GET', 'HEAD', 'PUT', 'OPTIONS'],
  });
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
