import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.ts';
import { StorageModule } from '../storage/storage.module.ts';
import { BlobsController } from './blobs.controller.ts';

@Module({
  imports: [AuthModule, StorageModule],
  controllers: [BlobsController],
})
export class BlobsModule {}
