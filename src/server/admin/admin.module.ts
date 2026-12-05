import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.ts';
import { StatsService } from '../stats/stats.service.ts';
import { StorageModule } from '../storage/storage.module.ts';
import { RoomsModule } from '../sync/rooms.module.ts';
import { AdminController } from './admin.controller.ts';

/** The administrator-only API behind the dashboard. */
@Module({
  imports: [AuthModule, StorageModule, RoomsModule],
  controllers: [AdminController],
  providers: [StatsService],
})
export class AdminModule {}
