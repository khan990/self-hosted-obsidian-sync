import { Injectable, UnauthorizedException } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { TokenService } from './token.service.ts';

/** Lets an HTTP request through only with `Authorization: Bearer <token>`. */
@Injectable()
export class BearerGuard implements CanActivate {
  constructor(private readonly tokens: TokenService) {}

  canActivate(context: ExecutionContext): boolean {
    const header = context.switchToHttp().getRequest<Request>().headers.authorization ?? '';
    if (!header.startsWith('Bearer ') || !this.tokens.matches(header.slice(7))) throw new UnauthorizedException();
    return true;
  }
}
