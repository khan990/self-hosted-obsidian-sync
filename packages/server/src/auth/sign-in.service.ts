import { HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import { UsersService } from '../accounts/users.service.ts';
import type { User } from '../accounts/users.service.ts';
import { LoginThrottle } from './login-throttle.ts';

/** The one place a username and password are checked, so every way of signing in shares the throttle. */
@Injectable()
export class SignInService {
  constructor(
    private readonly users: UsersService,
    private readonly throttle: LoginThrottle,
  ) {}

  /** The user, or a 429 while the name is blocked, or a 401. `name` is already normalised. */
  async check(name: string, password: string): Promise<User> {
    // Checked before the password, so a correct guess is not confirmed while the name is blocked.
    if (this.throttle.blocked(name)) throw new HttpException('too many failed sign-ins; try again later', 429);
    const user = await this.users.checkCredentials(name, password);
    if (!user) {
      this.throttle.failed(name);
      // The same answer for an unknown user, a wrong password and a disabled user.
      throw new UnauthorizedException('wrong username or password');
    }
    this.throttle.succeeded(name);
    return user;
  }
}
