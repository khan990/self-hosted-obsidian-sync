import { Module } from '@nestjs/common';
import { BearerGuard } from './bearer.guard.ts';
import { TokenService } from './token.service.ts';

@Module({
  providers: [TokenService, BearerGuard],
  exports: [TokenService, BearerGuard],
})
export class AuthModule {}
