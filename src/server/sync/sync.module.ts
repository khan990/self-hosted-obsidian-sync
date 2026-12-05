import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.ts';
import { StorageModule } from '../storage/storage.module.ts';
import { RoomsModule } from './rooms.module.ts';
import { SyncGateway } from './sync.gateway.ts';

@Module({
  imports: [AccountsModule, StorageModule, RoomsModule],
  providers: [SyncGateway],
})
export class SyncModule {}
