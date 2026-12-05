import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { BlobsModule } from './blobs/blobs.module.ts';
import { CompactionModule } from './compaction/compaction.module.ts';
import { ConfigModule } from './config/config.module.ts';
import type { ServerOptions } from './config/server-config.ts';
import { HealthModule } from './health/health.module.ts';
import { SyncModule } from './sync/sync.module.ts';

/**
 * The whole server:
 * - SyncModule: the WebSocket on /ws (hello, push, change fan-out)
 * - BlobsModule: HTTP upload and download of file contents
 * - CompactionModule: hourly removal of short-lived old versions
 * - HealthModule: /health
 */
@Module({})
export class AppModule {
  static forRoot(options: ServerOptions): DynamicModule {
    return {
      module: AppModule,
      imports: [ConfigModule.forRoot(options), SyncModule, BlobsModule, CompactionModule, HealthModule],
    };
  }
}
