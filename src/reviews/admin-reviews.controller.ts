import { Body, Controller, Param, Patch } from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import { AdminReviewsService } from './admin-reviews.service.js';
import type { AdminReviewResponse } from './reviews.responses.js';
import {
  reviewVisibilitySchema,
  type ReviewVisibilityInput,
} from './reviews.schemas.js';

/** Reviews in the admin panel (SRS 14, ADM-08, REV-04). Admins only. */
@Controller('admin/reviews')
export class AdminReviewsController {
  constructor(private readonly reviews: AdminReviewsService) {}

  @Permissions(Permission.REVIEW_MODERATE)
  @Patch(':id')
  setVisibility(
    @CurrentAuthUser() admin: AuthUser,
    @Param('id') id: string,
    @Body({ schema: reviewVisibilitySchema }) body: ReviewVisibilityInput,
  ): Promise<AdminReviewResponse> {
    return this.reviews.setHidden(admin.id, id, body.isHidden);
  }
}
