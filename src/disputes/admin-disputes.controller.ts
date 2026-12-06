import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import type { Page } from '../common/pagination.js';
import { AdminDisputesService } from './admin-disputes.service.js';
import type { AdminDisputeResponse } from './disputes.responses.js';
import {
  adminDisputesQuerySchema,
  resolveDisputeSchema,
  type AdminDisputesQuery,
  type ResolveDisputeInput,
} from './disputes.schemas.js';

/** Disputes in the admin panel (SRS 14.2, ADM-04). Admins only. */
@Controller('admin/disputes')
export class AdminDisputesController {
  constructor(private readonly disputes: AdminDisputesService) {}

  @Permissions(Permission.DISPUTE_READ_ANY)
  @Get()
  list(
    @Query({ schema: adminDisputesQuerySchema }) query: AdminDisputesQuery,
  ): Promise<Page<AdminDisputeResponse>> {
    return this.disputes.list(query);
  }

  @Permissions(Permission.DISPUTE_READ_ANY)
  @Get(':id')
  get(@Param('id') id: string): Promise<AdminDisputeResponse> {
    return this.disputes.get(id);
  }

  @HttpCode(200)
  @Permissions(Permission.DISPUTE_RESOLVE)
  @Post(':id/resolve')
  resolve(
    @CurrentAuthUser() admin: AuthUser,
    @Param('id') id: string,
    @Body({ schema: resolveDisputeSchema }) body: ResolveDisputeInput,
  ): Promise<AdminDisputeResponse> {
    return this.disputes.resolve(admin.id, id, body);
  }
}
