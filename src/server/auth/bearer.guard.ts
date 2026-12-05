import { ForbiddenException, Injectable, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { DevicesService } from '../accounts/devices.service.ts';
import type { Identity } from '../accounts/devices.service.ts';

type AuthedRequest = Request & { identity?: Identity };

function identify(devices: DevicesService, context: ExecutionContext): Identity {
  const req = context.switchToHttp().getRequest<AuthedRequest>();
  const header = req.headers.authorization ?? '';
  const identity = header.startsWith('Bearer ') ? devices.resolve(header.slice(7)) : null;
  if (!identity) throw new UnauthorizedException();
  req.identity = identity;
  return identity;
}

/** Lets an HTTP request through only with `Authorization: Bearer <token>` of a signed-in device. */
@Injectable()
export class BearerGuard implements CanActivate {
  constructor(private readonly devices: DevicesService) {}

  canActivate(context: ExecutionContext): boolean {
    identify(this.devices, context);
    return true;
  }
}

/** Like BearerGuard, and the token's user must be an administrator. */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly devices: DevicesService) {}

  canActivate(context: ExecutionContext): boolean {
    if (!identify(this.devices, context).admin) throw new ForbiddenException();
    return true;
  }
}

/** The user and device behind the request's token. Only for routes behind one of the guards above. */
export const Who = createParamDecorator((_: unknown, context: ExecutionContext): Identity => {
  return context.switchToHttp().getRequest<AuthedRequest>().identity!;
});
