import { Controller, Get, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { DevicesService } from '../accounts/devices.service.ts';
import { ServerConfig } from '../config/server-config.ts';
import { LOGIN_PATH, cookieToken, foreignOrigin } from './workspace-session.ts';

/** Named in the proxy's configuration: the one header it takes from this answer. */
export const UPSTREAM_HEADER = 'X-Workspace-Upstream';

/**
 * Asked by the reverse proxy before every request it passes to a workspace:
 * who is this, and which container is theirs? The proxy sends the visitor's
 * own headers along, and the method and path of the original request in
 * `X-Forwarded-Method` and `X-Forwarded-Uri`.
 *
 * It is harmless when reached directly: it says nothing without a valid cookie.
 */
@Controller('api/workspace')
export class WorkspaceVerifyController {
  constructor(
    private readonly config: ServerConfig,
    private readonly devices: DevicesService,
  ) {}

  @Get('verify')
  verify(@Req() req: Request, @Res() res: Response): void {
    res.setHeader('Cache-Control', 'no-store');
    // A page of another site, e.g. opening a WebSocket to a workspace. The cookie is not sent then either.
    if (foreignOrigin(req.headers, this.config.workspaceOrigin!)) {
      res.status(401).end();
      return;
    }
    const session = this.devices.resolveWorkspace(cookieToken(req.headers));
    if (session) {
      // User names are lowercase letters, digits, - and _, so this is always a valid service name.
      res.setHeader(UPSTREAM_HEADER, `workspace-${session.user}`);
      res.status(200).end();
      return;
    }
    if (isNavigation(req)) {
      res.redirect(302, this.config.workspaceOrigin + LOGIN_PATH);
      return;
    }
    res.status(401).end();
  }
}

/** Whether the original request loads a page, which can follow a redirect to the sign-in page usefully. */
function isNavigation(req: Request): boolean {
  const method = String(req.headers['x-forwarded-method'] ?? req.method).toUpperCase();
  if (method !== 'GET') return false;
  if (String(req.headers.upgrade ?? '').toLowerCase() === 'websocket') return false;
  const mode = req.headers['sec-fetch-mode'];
  if (typeof mode === 'string') return mode === 'navigate';
  // A browser too old to say: a request that asks for a page is one.
  return String(req.headers.accept ?? '').includes('text/html');
}
