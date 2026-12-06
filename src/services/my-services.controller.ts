import { Controller, Get, Query } from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import type { Page } from '../common/pagination.js';
import type { ServiceResponse } from './services.responses.js';
import { myServicesSchema, type MyServicesQuery } from './services.schemas.js';
import { ServicesService } from './services.service.js';

/** GET /me/services only. The rest of /me (profile) belongs to the partner's module. */
@Controller('me/services')
export class MyServicesController {
  constructor(private readonly services: ServicesService) {}

  /** Logged-in member: all statuses (SRV-06). */
  @Permissions(Permission.SERVICE_READ)
  @Get()
  list(
    @CurrentAuthUser() user: AuthUser,
    @Query({ schema: myServicesSchema }) query: MyServicesQuery,
  ): Promise<Page<ServiceResponse>> {
    return this.services.listMine(user.id, query);
  }
}
