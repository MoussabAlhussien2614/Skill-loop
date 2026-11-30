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
import { AdminDisputesService } from './admin-disputes.service.js';
import type { AdminDisputeResponse } from './disputes.responses.js';
import {
  adminDisputesQuerySchema,
  resolveDisputeSchema,
  type AdminDisputesQuery,
  type ResolveDisputeInput,
} from './disputes.schemas.js';

/** Disputes in the admin panel (SRS 14.2, ADM-04). Admins only. */
@RequireAdmin()
@Controller('admin/disputes')
export class AdminDisputesController {
  constructor(private readonly disputes: AdminDisputesService) {}

  @Get()
  list(
    @Query({ schema: adminDisputesQuerySchema }) query: AdminDisputesQuery,
  ): Promise<Page<AdminDisputeResponse>> {
    return this.disputes.list(query);
  }

  @Get(':id')
  get(@Param('id') id: string): Promise<AdminDisputeResponse> {
    return this.disputes.get(id);
  }

  @HttpCode(200)
  @Post(':id/resolve')
  resolve(
    @CurrentAuthUser() admin: AuthUser,
    @Param('id') id: string,
    @Body({ schema: resolveDisputeSchema }) body: ResolveDisputeInput,
  ): Promise<AdminDisputeResponse> {
    return this.disputes.resolve(admin.id, id, body);
  }
}
