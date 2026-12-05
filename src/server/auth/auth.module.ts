import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.ts';
import { RoomsModule } from '../sync/rooms.module.ts';
import { AuthController } from './auth.controller.ts';
import { AdminGuard, BearerGuard } from './bearer.guard.ts';
import { LoginThrottle } from './login-throttle.ts';

/** Sign-in, and the guards that check a request's token. */
@Module({
  imports: [AccountsModule, RoomsModule],
  controllers: [AuthController],
  providers: [BearerGuard, AdminGuard, LoginThrottle],
  exports: [BearerGuard, AdminGuard, AccountsModule],
})
export class AuthModule {}
