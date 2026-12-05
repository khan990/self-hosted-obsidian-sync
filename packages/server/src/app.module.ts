import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { AdminModule } from './admin/admin.module.ts';
import { AuthModule } from './auth/auth.module.ts';
import { BlobsModule } from './blobs/blobs.module.ts';
import { CompactionModule } from './compaction/compaction.module.ts';
import { ConfigModule } from './config/config.module.ts';
import type { ServerOptions } from './config/server-config.ts';
import { HealthModule } from './health/health.module.ts';
import { SearchModule } from './search/search.module.ts';
import { SyncModule } from './sync/sync.module.ts';
import { VaultsModule } from './vaults/vaults.module.ts';
import { WorkspaceModule } from './workspace/workspace.module.ts';

/**
 * The whole server:
 * - AuthModule: sign-in under /api/auth, and the users, devices and memberships behind it
 * - VaultsModule: /api/vaults, the vaults a user can sync
 * - SearchModule: /api/vaults/:vault/search, finding notes by their text
 * - AdminModule: /api/admin, what the dashboard reads and changes
 * - SyncModule: the WebSocket on /ws (hello, push, change fan-out)
 * - BlobsModule: HTTP upload and download of file contents
 * - CompactionModule: hourly removal of short-lived old versions
 * - HealthModule: /health
 * - WorkspaceModule: sign-in and the proxy's check for hosted Obsidian; only with a workspace origin
 */
@Module({})
export class AppModule {
  static forRoot(options: ServerOptions): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(options),
        AuthModule,
        VaultsModule,
        SearchModule,
        AdminModule,
        SyncModule,
        BlobsModule,
        CompactionModule,
        HealthModule,
        // Not registered at all without an origin, so its paths answer 404 like any unknown path.
        ...(options.workspaceOrigin ? [WorkspaceModule] : []),
      ],
    };
  }
}
