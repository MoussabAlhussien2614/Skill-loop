import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import { RequireAdmin } from '../auth/guards/index.js';
import type { AdminPointPackageResponse } from './payments.responses.js';
import {
  createPointPackageSchema,
  updatePointPackageSchema,
  type CreatePointPackageInput,
  type UpdatePointPackageInput,
} from './payments.schemas.js';
import { PointPackagesService } from './point-packages.service.js';

/** Points packages in the admin panel (SRS 14, ADM-14, PAY-15). Admins only. */
@RequireAdmin()
@Controller('admin/point-packages')
export class AdminPointPackagesController {
  constructor(private readonly packages: PointPackagesService) {}

  /** Every package, inactive ones included, in display order. */
  @Get()
  async list(): Promise<{ data: AdminPointPackageResponse[] }> {
    return { data: await this.packages.adminList() };
  }

  @Post()
  create(
    @CurrentAuthUser() admin: AuthUser,
    @Body({ schema: createPointPackageSchema }) body: CreatePointPackageInput,
  ): Promise<AdminPointPackageResponse> {
    return this.packages.create(admin.id, body);
  }

  /** Past payments keep their own snapshot of points and price. */
  @Patch(':id')
  update(
    @CurrentAuthUser() admin: AuthUser,
    @Param('id') id: string,
    @Body({ schema: updatePointPackageSchema }) body: UpdatePointPackageInput,
  ): Promise<AdminPointPackageResponse> {
    return this.packages.update(admin.id, id, body);
  }
}
