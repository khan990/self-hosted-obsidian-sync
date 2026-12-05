import { BadRequestException, Body, Controller, ConflictException, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { VAULT_RE } from '@vaultsync/core/protocol';
import type { Identity } from '../accounts/devices.service.ts';
import { MembershipService } from '../accounts/membership.service.ts';
import { BearerGuard, Who } from '../auth/bearer.guard.ts';

/** The vaults the signed-in user can sync, and creating a new one. */
@Controller('api/vaults')
@UseGuards(BearerGuard)
export class VaultsController {
  constructor(private readonly membership: MembershipService) {}

  @Get()
  list(@Who() who: Identity) {
    return this.membership.vaultsOf(who.user);
  }

  @Post()
  @HttpCode(201)
  create(@Who() who: Identity, @Body() body: { name?: unknown } = {}) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!VAULT_RE.test(name)) throw new BadRequestException('a vault name is 1 to 64 letters, digits, - and _');
    // The same answer whether or not the caller is a member of the existing vault.
    if (!this.membership.createVault(name, who.user)) throw new ConflictException('that vault name is taken');
    return { name, role: 'owner' };
  }
}
