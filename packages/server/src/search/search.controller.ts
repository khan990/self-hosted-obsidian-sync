import { BadRequestException, Controller, Get, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';
import { VAULT_RE } from '@vaultsync/core/protocol';
import type { Identity } from '../accounts/devices.service.ts';
import { MembershipService } from '../accounts/membership.service.ts';
import { BearerGuard, Who } from '../auth/bearer.guard.ts';
import { MAX_QUERY, MIN_QUERY, SearchService } from './search.service.ts';
import type { SearchAnswer } from './search.service.ts';

/** Search of a vault's note contents, for its members in any role. */
@Controller('api/vaults/:vault/search')
@UseGuards(BearerGuard)
export class SearchController {
  constructor(
    private readonly membership: MembershipService,
    private readonly searcher: SearchService,
  ) {}

  @Get()
  search(@Who() who: Identity, @Param('vault') vault: string, @Query('q') q: unknown): Promise<SearchAnswer> {
    // The same answer for a vault that does not exist and one the caller is not a member of.
    if (!VAULT_RE.test(vault) || !this.membership.role(vault, who.user)) throw new NotFoundException();
    const query = typeof q === 'string' ? q.trim() : '';
    if (query.length < MIN_QUERY || query.length > MAX_QUERY) {
      throw new BadRequestException(`a search is ${MIN_QUERY} to ${MAX_QUERY} characters`);
    }
    return this.searcher.search(vault, query);
  }
}
