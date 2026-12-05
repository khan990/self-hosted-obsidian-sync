import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { DevicesService } from '../accounts/devices.service.ts';
import type { Device } from '../accounts/devices.service.ts';
import { MembershipService, isRole } from '../accounts/membership.service.ts';
import { UsersService } from '../accounts/users.service.ts';
import { AdminGuard } from '../auth/bearer.guard.ts';
import { StatsService, lastDay, parseRange } from '../stats/stats.service.ts';
import { StoreService } from '../storage/store.service.ts';
import { RoomsService } from '../sync/rooms.service.ts';
import type { JoinedClient } from '../sync/rooms.service.ts';

/**
 * What the dashboard reads and changes. Administrators only.
 * Nothing here returns a password hash, a token or a token hash.
 */
@Controller('api/admin')
@UseGuards(AdminGuard)
export class AdminController {
  constructor(
    private readonly users: UsersService,
    private readonly devices: DevicesService,
    private readonly membership: MembershipService,
    private readonly stats: StatsService,
    private readonly rooms: RoomsService,
    private readonly store: StoreService,
  ) {}

  /** Connections of signed-in devices. A dashboard session never joins a vault, so every joined client counts. */
  private connected(): JoinedClient[] {
    return [...this.rooms.joined()];
  }

  @Get('overview')
  overview(@Query('from') from?: string, @Query('to') to?: string) {
    const range = parseRange(from, to);
    const connected = this.connected();
    const vaults = this.membership.allVaults();
    const byUser = new Map<string, { user: string; changes: number; conflicts: number; devices: object[] }>();
    for (const row of this.stats.byUserAndDevice(range)) {
      let entry = byUser.get(row.user);
      if (!entry) byUser.set(row.user, (entry = { user: row.user, changes: 0, conflicts: 0, devices: [] }));
      entry.changes += row.changes;
      entry.conflicts += row.conflicts;
      entry.devices.push({ device: row.device, changes: row.changes, conflicts: row.conflicts });
    }
    return {
      range,
      clients: { connected: connected.length, known: this.devices.known().length },
      vaults: {
        total: vaults.length,
        active: new Set(connected.map((c) => c.session.vault)).size,
        bytes: vaults.reduce((sum, v) => sum + v.bytes, 0),
      },
      ...this.stats.totals(range),
      byUser: [...byUser.values()].sort((a, b) => b.changes - a.changes || a.user.localeCompare(b.user)),
    };
  }

  @Get('clients')
  clients() {
    const counts = this.stats.byDeviceId(lastDay());
    const connected = this.connected();
    const online = new Set(connected.map((c) => c.session.device.id));
    return {
      connected: connected
        .map((c) => ({
          deviceId: c.session.device.id,
          device: c.session.device.name,
          platform: c.session.device.platform,
          user: c.session.user,
          vault: c.session.vault,
          joinedAt: c.session.joinedAt,
          address: c.address,
          changes: counts.get(c.session.device.id)?.changes ?? 0,
          conflicts: counts.get(c.session.device.id)?.conflicts ?? 0,
        }))
        .sort((a, b) => a.user.localeCompare(b.user) || a.device.localeCompare(b.device)),
      offline: this.devices
        .known()
        .filter((d) => !online.has(d.id))
        .map((d) => ({ deviceId: d.id, device: d.name, platform: d.platform, user: d.user, lastSeenAt: d.lastSeenAt })),
    };
  }

  // ------------------------------------------------------------------ users

  @Get('users')
  listUsers() {
    const changes = new Map(this.stats.byUser(lastDay()).map((r) => [r.user, r.changes]));
    const deviceCount = new Map<string, number>();
    for (const d of this.devices.known()) deviceCount.set(d.user, (deviceCount.get(d.user) ?? 0) + 1);
    return this.users.list().map((u) => ({
      name: u.name,
      admin: u.admin,
      disabled: u.disabled,
      createdAt: u.createdAt,
      devices: deviceCount.get(u.name) ?? 0,
      changes: changes.get(u.name) ?? 0,
    }));
  }

  @Post('users')
  @HttpCode(201)
  async createUser(@Body() body: { name?: unknown; password?: unknown; admin?: unknown } = {}) {
    const user = await this.users.create(body.name, body.password, body.admin === true);
    return { name: user.name, admin: user.admin, disabled: user.disabled };
  }

  @Get('users/:name')
  userDetail(@Param('name') name: string, @Query('from') from?: string, @Query('to') to?: string) {
    const user = this.users.get(name);
    const range = parseRange(from, to);
    const online = new Set(this.connected().map((c) => c.session.device.id));
    return {
      name: user.name,
      admin: user.admin,
      disabled: user.disabled,
      createdAt: user.createdAt,
      range,
      devices: this.devices.known(user.name).map((d: Device) => ({
        id: d.id,
        name: d.name,
        platform: d.platform,
        lastSeenAt: d.lastSeenAt,
        online: online.has(d.id),
      })),
      vaults: this.membership.vaultsOf(user.name).map((v) => ({ vault: v.name, role: v.role })),
      byDevice: this.stats.devicesOf(user.name, range),
      byVault: this.stats.vaultsOf(user.name, range),
    };
  }

  @Patch('users/:name')
  async updateUser(
    @Param('name') name: string,
    @Body() body: { password?: unknown; admin?: unknown; disabled?: unknown } = {},
  ) {
    const user = this.users.get(name);
    for (const key of ['admin', 'disabled'] as const) {
      if (body[key] !== undefined && typeof body[key] !== 'boolean') throw new BadRequestException(`${key} must be true or false`);
    }
    // A password reset leaves the user's devices signed in.
    if (body.password !== undefined) await this.users.setPassword(user.name, body.password);
    if (typeof body.admin === 'boolean') this.users.setAdmin(user.name, body.admin);
    if (typeof body.disabled === 'boolean') {
      this.users.setDisabled(user.name, body.disabled);
      if (body.disabled) {
        this.devices.revokeAllOf(user.name);
        this.rooms.closeUser(user.name);
      }
    }
    const updated = this.users.get(user.name);
    return { name: updated.name, admin: updated.admin, disabled: updated.disabled };
  }

  @Delete('devices/:id')
  @HttpCode(204)
  revokeDevice(@Param('id') id: string): void {
    const deviceId = Number(id);
    if (!Number.isSafeInteger(deviceId) || !this.devices.revoke(deviceId)) throw new NotFoundException('no such device');
    this.rooms.closeDevice(deviceId);
  }

  // ------------------------------------------------------------------ vaults

  @Get('vaults')
  listVaults() {
    const live = new Map<string, number>();
    for (const c of this.connected()) live.set(c.session.vault, (live.get(c.session.vault) ?? 0) + 1);
    return this.membership.allVaults().map((v) => ({
      ...v,
      members: this.membership.members(v.name),
      clients: live.get(v.name) ?? 0,
    }));
  }

  @Put('vaults/:vault/members/:user')
  @HttpCode(204)
  setMember(@Param('vault') vault: string, @Param('user') name: string, @Body() body: { role?: unknown } = {}): void {
    if (!isRole(body.role)) throw new BadRequestException('role must be owner, editor or reader');
    if (!this.store.vault(vault)) throw new NotFoundException('no such vault');
    // A change to reader needs no disconnect: every push looks the role up again.
    this.membership.set(vault, this.users.get(name).name, body.role);
  }

  @Delete('vaults/:vault/members/:user')
  @HttpCode(204)
  removeMember(@Param('vault') vault: string, @Param('user') name: string): void {
    const user = this.users.get(name).name;
    if (!this.membership.remove(vault, user)) throw new NotFoundException('not a member of that vault');
    this.rooms.closeUserInVault(user, vault);
  }
}
