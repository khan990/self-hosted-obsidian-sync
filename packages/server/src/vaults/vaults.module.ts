import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.ts';
import { VaultsController } from './vaults.controller.ts';

@Module({
  imports: [AuthModule],
  controllers: [VaultsController],
})
export class VaultsModule {}
