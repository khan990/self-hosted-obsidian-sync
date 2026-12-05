import { Controller, Get, Header } from '@nestjs/common';

/** For load balancers and uptime checks. Needs no token. */
@Controller('health')
export class HealthController {
  @Get()
  @Header('Content-Type', 'text/plain')
  check(): string {
    return 'ok';
  }
}
