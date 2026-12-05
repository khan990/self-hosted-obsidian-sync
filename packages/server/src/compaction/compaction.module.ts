import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module.ts';
import { CompactionService } from './compaction.service.ts';

@Module({
  imports: [StorageModule],
  providers: [CompactionService],
  exports: [CompactionService],
})
export class CompactionModule {}
