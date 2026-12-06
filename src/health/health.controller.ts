import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/authorization.decorators.js';

/**
 * GET /api/v1/health: "the process is up and answering". Public and with no
 * database call, so a load balancer can probe it often and cheaply.
 */
@Controller('health')
export class HealthController {
  @Public()
  @Get()
  check(): { status: 'ok' } {
    return { status: 'ok' };
  }
}
