import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/authorization.decorators.js';
import type { PointPackageResponse } from './payments.responses.js';
import { PointPackagesService } from './point-packages.service.js';

@Controller('point-packages')
export class PointPackagesController {
  constructor(private readonly packages: PointPackagesService) {}

  /** Anyone, no login (PAY-01). */
  @Public()
  @Get()
  async list(): Promise<{ data: PointPackageResponse[] }> {
    return { data: await this.packages.listActive() };
  }
}
