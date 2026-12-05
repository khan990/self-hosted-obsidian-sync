import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.ts';
import { StorageModule } from '../storage/storage.module.ts';
import { RoomsService } from './rooms.service.ts';
import { SyncGateway } from './sync.gateway.ts';

@Module({
  imports: [AuthModule, StorageModule],
  providers: [RoomsService, SyncGateway],
})
export class SyncModule {}
