import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.ts';
import { RoomsModule } from '../sync/rooms.module.ts';
import { VaultsController } from './vaults.controller.ts';

@Module({
  imports: [AuthModule, RoomsModule],
  controllers: [VaultsController],
})
export class VaultsModule {}
