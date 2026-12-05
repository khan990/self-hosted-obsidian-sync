import { Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { ServerConfig } from '../config/server-config.ts';
import { MembershipService } from './membership.service.ts';
import { UsersService, normalizeUserName } from './users.service.ts';

export const MIN_ADMIN_PASSWORD_LENGTH = 12;

/** Thrown when the server has no users and was not told who the first administrator is. */
export class BootstrapError extends Error {}

/**
 * A server without users cannot be signed in to, so the first start creates an
 * administrator from the configuration. That administrator also becomes the
 * owner of every vault that has no members, which is how vaults from before
 * user accounts stay reachable. Once any user exists this does nothing.
 */
@Injectable()
export class BootstrapService implements OnModuleInit {
  constructor(
    private readonly users: UsersService,
    private readonly membership: MembershipService,
    private readonly config: ServerConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    if (this.users.count() > 0) return;
    const admin = this.config.admin;
    if (!admin || admin.password.length < MIN_ADMIN_PASSWORD_LENGTH) {
      throw new BootstrapError(
        `This server has no users yet. Set VAULTSYNC_ADMIN_PASSWORD to a password of at least ` +
          `${MIN_ADMIN_PASSWORD_LENGTH} characters to create the first administrator.`,
      );
    }
    const user = await this.users.create(admin.user, admin.password, true, () => {
      this.membership.adoptOrphans(normalizeUserName(admin.user));
    });
    this.config.log(`created the administrator "${user.name}"`);
  }
}
