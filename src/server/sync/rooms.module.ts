import { Module } from '@nestjs/common';
import { RoomsService } from './rooms.service.ts';

/** Its own module so that sign-in and the admin API can see, and close, connections. */
@Module({
  providers: [RoomsService],
  exports: [RoomsService],
})
export class RoomsModule {}
