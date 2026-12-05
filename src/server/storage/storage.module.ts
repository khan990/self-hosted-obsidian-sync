import { Module } from '@nestjs/common';
import { BlobService } from './blob.service.ts';
import { StoreService } from './store.service.ts';

/** Everything the server keeps on disk: the SQLite database and the blob files. */
@Module({
  providers: [StoreService, BlobService],
  exports: [StoreService, BlobService],
})
export class StorageModule {}
