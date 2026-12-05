import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.ts';
import { StorageModule } from '../storage/storage.module.ts';
import { SearchController } from './search.controller.ts';
import { SearchService } from './search.service.ts';

/** /api/vaults/:vault/search: finding notes by what they say. */
@Module({
  imports: [AuthModule, StorageModule],
  controllers: [SearchController],
  providers: [SearchService],
})
export class SearchModule {}
