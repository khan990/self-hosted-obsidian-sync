import { BadRequestException, Body, Controller, ForbiddenException, Get, Header, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { DevicesService, WORKSPACE_SESSION_MS } from '../accounts/devices.service.ts';
import { normalizeUserName } from '../accounts/users.service.ts';
import { SignInService } from '../auth/sign-in.service.ts';
import { ServerConfig } from '../config/server-config.ts';
import { LOGIN_CSP, LOGIN_PAGE } from './login-page.ts';
import { clearedCookie, cookieToken, foreignOrigin, sessionCookie } from './workspace-session.ts';

interface SessionBody {
  username?: unknown;
  password?: unknown;
}

/**
 * Signing in to, and out of, the workspace origin. These paths are reached
 * through the reverse proxy without its check, because they are what a
 * visitor without a session needs.
 */
@Controller('_vaultsync')
export class WorkspaceSessionController {
  constructor(
    private readonly config: ServerConfig,
    private readonly signIn: SignInService,
    private readonly devices: DevicesService,
  ) {}

  @Get('login')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Content-Security-Policy', LOGIN_CSP)
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('Cache-Control', 'no-store')
  loginPage(): string {
    return LOGIN_PAGE;
  }

  @Post('session')
  @HttpCode(204)
  async create(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: SessionBody = {}): Promise<void> {
    this.refuseOtherSites(req);
    const name = normalizeUserName(body.username);
    if (!name || typeof body.password !== 'string') throw new BadRequestException('username and password are required');
    const user = await this.signIn.check(name, body.password);
    const { token } = this.devices.issue(user.name, 'workspace', null, 'workspace');
    res.setHeader('Set-Cookie', sessionCookie(token, WORKSPACE_SESSION_MS));
  }

  /** Signing out twice, or without a session, is not an error. */
  @Post('session/logout')
  @HttpCode(204)
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): void {
    this.refuseOtherSites(req);
    const session = this.devices.resolveWorkspace(cookieToken(req.headers));
    if (session) this.devices.revoke(session.device.id);
    res.setHeader('Set-Cookie', clearedCookie());
  }

  /** The cookie's SameSite=Strict already keeps it off such requests; this refuses them outright. */
  private refuseOtherSites(req: Request): void {
    if (foreignOrigin(req.headers, this.config.workspaceOrigin!)) throw new ForbiddenException('not from the workspace origin');
  }
}
