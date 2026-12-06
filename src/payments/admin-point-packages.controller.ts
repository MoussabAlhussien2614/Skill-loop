import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import type { AdminPointPackageResponse } from './payments.responses.js';
import {
  createPointPackageSchema,
  updatePointPackageSchema,
  type CreatePointPackageInput,
  type UpdatePointPackageInput,
} from './payments.schemas.js';
import { PointPackagesService } from './point-packages.service.js';

/** Points packages in the admin panel (SRS 14, ADM-14, PAY-15). Admins only. */
@Controller('admin/point-packages')
export class AdminPointPackagesController {
  constructor(private readonly packages: PointPackagesService) {}

  /** Every package, inactive ones included, in display order. */
  @Permissions(Permission.PACKAGE_READ_ANY)
  @Get()
  async list(): Promise<{ data: AdminPointPackageResponse[] }> {
    return { data: await this.packages.adminList() };
  }

  @Permissions(Permission.PACKAGE_CREATE)
  @Post()
  create(
    @CurrentAuthUser() admin: AuthUser,
    @Body({ schema: createPointPackageSchema }) body: CreatePointPackageInput,
  ): Promise<AdminPointPackageResponse> {
    return this.packages.create(admin.id, body);
  }

  /** Past payments keep their own snapshot of points and price. */
  @Permissions(Permission.PACKAGE_UPDATE)
  @Patch(':id')
  update(
    @CurrentAuthUser() admin: AuthUser,
    @Param('id') id: string,
    @Body({ schema: updatePointPackageSchema }) body: UpdatePointPackageInput,
  ): Promise<AdminPointPackageResponse> {
    return this.packages.update(admin.id, id, body);
  }
}
