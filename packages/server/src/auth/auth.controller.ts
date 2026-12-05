import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { DevicesService } from '../accounts/devices.service.ts';
import type { Identity } from '../accounts/devices.service.ts';
import { normalizeUserName } from '../accounts/users.service.ts';
import { RoomsService } from '../sync/rooms.service.ts';
import { BearerGuard, Who } from './bearer.guard.ts';
import { SignInService } from './sign-in.service.ts';

interface LoginBody {
  username?: unknown;
  password?: unknown;
  device?: unknown;
  platform?: unknown;
  kind?: unknown;
}

/** Signing in and out. A sign-in exchanges a username and password for a token bound to one device. */
@Controller('api')
export class AuthController {
  constructor(
    private readonly signIn: SignInService,
    private readonly devices: DevicesService,
    private readonly rooms: RoomsService,
  ) {}

  @Post('auth/login')
  @HttpCode(200)
  async login(@Body() body: LoginBody = {}) {
    const name = normalizeUserName(body.username);
    const device = typeof body.device === 'string' ? body.device.trim() : '';
    if (!name || typeof body.password !== 'string') throw new BadRequestException('username and password are required');
    if (device.length < 1 || device.length > 64) throw new BadRequestException('a device name is 1 to 64 characters');
    const platform = typeof body.platform === 'string' && body.platform ? body.platform.slice(0, 32) : null;
    // Sessions of the dashboard and of the web editor; anything else is a device. A workspace session is not issued here.
    const kind = body.kind === 'web' || body.kind === 'editor' ? body.kind : 'device';

    const user = await this.signIn.check(name, body.password);
    const issued = this.devices.issue(user.name, device, platform, kind);
    // The device's previous token, if it had one, no longer works: drop what was joined with it.
    if (kind === 'device') this.rooms.closeDevice(issued.device.id);
    return { token: issued.token, user: { name: user.name, admin: user.admin }, device: issued.device.name };
  }

  @Post('auth/logout')
  @UseGuards(BearerGuard)
  @HttpCode(204)
  logout(@Who() who: Identity): void {
    this.devices.revoke(who.device.id);
    this.rooms.closeDevice(who.device.id);
  }

  @Get('me')
  @UseGuards(BearerGuard)
  me(@Who() who: Identity) {
    return { name: who.user, admin: who.admin, device: who.device.name };
  }
}
