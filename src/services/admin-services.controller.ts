import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import { RequireAdmin } from '../auth/guards/index.js';
import type { Page } from '../common/pagination.js';
import { AdminServicesService } from './admin-services.service.js';
import type { ServiceResponse } from './services.responses.js';
import {
  adminServicesSchema,
  archiveServiceSchema,
  type AdminServicesQuery,
  type ArchiveServiceInput,
} from './services.schemas.js';

/** Services in the admin panel (SRS 14, ADM-07). Admins only. */
@RequireAdmin()
@Controller('admin/services')
export class AdminServicesController {
  constructor(private readonly services: AdminServicesService) {}

  @Get()
  list(
    @Query({ schema: adminServicesSchema }) query: AdminServicesQuery,
  ): Promise<Page<ServiceResponse>> {
    return this.services.list(query);
  }

  @HttpCode(200)
  @Post(':id/archive')
  archive(
    @CurrentAuthUser() admin: AuthUser,
    @Param('id') id: string,
    @Body({ schema: archiveServiceSchema }) body: ArchiveServiceInput,
  ): Promise<ServiceResponse> {
    return this.services.archive(admin.id, id, body);
  }
}
