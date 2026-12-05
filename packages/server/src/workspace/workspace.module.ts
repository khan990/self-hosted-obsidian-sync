import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.ts';
import { WorkspaceSessionController } from './workspace-session.controller.ts';
import { WorkspaceVerifyController } from './workspace-verify.controller.ts';

/**
 * Hosted Obsidian ("workspaces"): a browser session on the workspace origin,
 * and the check the reverse proxy makes before it lets a request through to a
 * user's container. Registered only when a workspace origin is configured.
 */
@Module({
  imports: [AuthModule],
  controllers: [WorkspaceSessionController, WorkspaceVerifyController],
})
export class WorkspaceModule {}
