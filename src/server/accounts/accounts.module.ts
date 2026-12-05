import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module.ts';
import { BootstrapService } from './bootstrap.service.ts';
import { DevicesService } from './devices.service.ts';
import { MembershipService } from './membership.service.ts';
import { PasswordService } from './password.service.ts';
import { UsersService } from './users.service.ts';

/** Users, their signed-in devices, and which vaults each user may use. */
@Module({
  imports: [StorageModule],
  providers: [PasswordService, UsersService, DevicesService, MembershipService, BootstrapService],
  exports: [UsersService, DevicesService, MembershipService],
})
export class AccountsModule {}
