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
import type { AdminVerificationRequestResponse } from './verification.responses.js';
import {
  adminVerificationListSchema,
  reasonSchema,
  type AdminVerificationListQuery,
  type ReasonInput,
} from './verification.schemas.js';
import { VerificationService } from './verification.service.js';

/** Verified badge requests in the admin panel (SRS 14, ADM-12, VER-03). Admins only. */
@RequireAdmin()
@Controller('admin/verification-requests')
export class AdminVerificationController {
  constructor(private readonly verification: VerificationService) {}

  /** Default PENDING, oldest first (the work queue). */
  @Get()
  list(
    @Query({ schema: adminVerificationListSchema })
    query: AdminVerificationListQuery,
  ): Promise<Page<AdminVerificationRequestResponse>> {
    return this.verification.list(query);
  }

  @Get(':id')
  get(@Param('id') id: string): Promise<AdminVerificationRequestResponse> {
    return this.verification.get(id);
  }

  /** Badge + the first-time 100 points (VER-05), email to the member. */
  @HttpCode(200)
  @Post(':id/approve')
  approve(
    @CurrentAuthUser() admin: AuthUser,
    @Param('id') id: string,
  ): Promise<AdminVerificationRequestResponse> {
    return this.verification.approve(id, admin.id);
  }

  /** The reason is shown to the member (VER-06). */
  @HttpCode(200)
  @Post(':id/reject')
  reject(
    @CurrentAuthUser() admin: AuthUser,
    @Param('id') id: string,
    @Body({ schema: reasonSchema }) body: ReasonInput,
  ): Promise<AdminVerificationRequestResponse> {
    return this.verification.reject(id, admin.id, body.reason);
  }
}
