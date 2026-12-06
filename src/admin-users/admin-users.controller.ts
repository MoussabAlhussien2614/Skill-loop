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
import {
  reasonSchema,
  type ReasonInput,
} from '../verification/verification.schemas.js';
import { VerificationService } from '../verification/verification.service.js';
import type { WalletTransactionResponse } from '../wallet/wallet-history.service.js';
import type {
  AdminUserDetailsResponse,
  AdminUserListItemResponse,
} from './admin-users.responses.js';
import {
  adminUsersQuerySchema,
  pointsAdjustmentSchema,
  suspendSchema,
  type AdminUsersQuery,
  type PointsAdjustmentInput,
  type SuspendInput,
} from './admin-users.schemas.js';
import { AdminUsersService } from './admin-users.service.js';

/** Members in the admin panel (SRS 14, ADM-05, ADM-06). Admins only. */
@Controller('admin/users')
export class AdminUsersController {
  constructor(
    private readonly adminUsers: AdminUsersService,
    private readonly verification: VerificationService,
  ) {}

  /** Search members by name, email or phone. */
  @Permissions(Permission.MEMBER_READ)
  @Get()
  list(
    @Query({ schema: adminUsersQuerySchema }) query: AdminUsersQuery,
  ): Promise<Page<AdminUserListItemResponse>> {
    return this.adminUsers.list(query);
  }

  /** Profile, balances, booking counts and the last 20 transactions. */
  @Permissions(Permission.MEMBER_READ)
  @Get(':id')
  details(@Param('id') id: string): Promise<AdminUserDetailsResponse> {
    return this.adminUsers.details(id);
  }

  /** Logs the member out everywhere and cancels their PENDING bookings with full refunds. */
  @HttpCode(200)
  @Permissions(Permission.MEMBER_SUSPEND)
  @Post(':id/suspend')
  suspend(
    @CurrentAuthUser() admin: AuthUser,
    @Param('id') id: string,
    @Body({ schema: suspendSchema }) body: SuspendInput,
  ): Promise<AdminUserDetailsResponse> {
    return this.adminUsers.suspend(admin.id, id, body.reason);
  }

  @HttpCode(200)
  @Permissions(Permission.MEMBER_UNSUSPEND)
  @Post(':id/unsuspend')
  unsuspend(
    @CurrentAuthUser() admin: AuthUser,
    @Param('id') id: string,
  ): Promise<AdminUserDetailsResponse> {
    return this.adminUsers.unsuspend(admin.id, id);
  }

  /** An ADMIN_ADJUSTMENT; the balance never goes below 0. */
  @HttpCode(200)
  @Permissions(Permission.MEMBER_ADJUST_POINTS)
  @Post(':id/points-adjustment')
  adjustPoints(
    @CurrentAuthUser() admin: AuthUser,
    @Param('id') id: string,
    @Body({ schema: pointsAdjustmentSchema }) body: PointsAdjustmentInput,
  ): Promise<WalletTransactionResponse> {
    return this.adminUsers.adjustPoints(admin.id, id, body);
  }

  /**
   * VER-07: clears the badge, marks the approved request REVOKED, emails the
   * member; no points are taken back. Answers the member's admin view.
   */
  @HttpCode(200)
  @Permissions(Permission.MEMBER_REMOVE_BADGE)
  @Post(':id/remove-badge')
  async removeBadge(
    @CurrentAuthUser() admin: AuthUser,
    @Param('id') userId: string,
    @Body({ schema: reasonSchema }) body: ReasonInput,
  ): Promise<AdminUserDetailsResponse> {
    await this.verification.removeBadge(userId, admin.id, body.reason);
    return this.adminUsers.details(userId);
  }
}
