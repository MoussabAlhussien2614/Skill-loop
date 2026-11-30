import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import { RequireAdmin } from '../auth/guards/index.js';
import {
  reasonSchema,
  type ReasonInput,
} from '../verification/verification.schemas.js';
import { VerificationService } from '../verification/verification.service.js';
import type { AdminUserDetailsResponse } from './admin-users.responses.js';
import { AdminUsersService } from './admin-users.service.js';

/** Members in the admin panel (SRS 14). Admins only. */
@RequireAdmin()
@Controller('admin/users')
export class AdminUsersController {
  constructor(
    private readonly adminUsers: AdminUsersService,
    private readonly verification: VerificationService,
  ) {}

  /**
   * VER-07: clears the badge, marks the approved request REVOKED, emails the
   * member; no points are taken back. Answers the member's admin view.
   */
  @HttpCode(200)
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
