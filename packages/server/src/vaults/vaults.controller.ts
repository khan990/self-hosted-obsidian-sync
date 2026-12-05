import { BadRequestException, Body, Controller, ConflictException, Get, HttpCode, NotFoundException, Param, Post, UseGuards } from '@nestjs/common';
import { VAULT_RE } from '@vaultsync/core/protocol';
import type { Identity } from '../accounts/devices.service.ts';
import { MembershipService } from '../accounts/membership.service.ts';
import { BearerGuard, Who } from '../auth/bearer.guard.ts';
import { RoomsService } from '../sync/rooms.service.ts';

/** The vaults the signed-in user can sync, and creating a new one. */
@Controller('api/vaults')
@UseGuards(BearerGuard)
export class VaultsController {
  constructor(
    private readonly membership: MembershipService,
    private readonly rooms: RoomsService,
  ) {}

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

  /** Who is connected to the vault right now. For its members; anybody else is told there is no such vault. */
  @Get(':vault/clients')
  clients(@Who() who: Identity, @Param('vault') vault: string) {
    if (!VAULT_RE.test(vault) || !this.membership.role(vault, who.user)) throw new NotFoundException();
    return [...this.rooms.members(vault)]
      .map((client) => ({
        device: client.session.device.name,
        user: client.session.user,
        platform: client.session.device.platform,
        joinedAt: client.session.joinedAt,
      }))
      .sort((a, b) => a.user.localeCompare(b.user) || a.device.localeCompare(b.device) || a.joinedAt - b.joinedAt);
  }
}
