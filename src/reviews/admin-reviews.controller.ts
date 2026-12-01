import { Body, Controller, Param, Patch } from '@nestjs/common';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import { RequireAdmin } from '../auth/guards/index.js';
import { AdminReviewsService } from './admin-reviews.service.js';
import type { AdminReviewResponse } from './reviews.responses.js';
import {
  reviewVisibilitySchema,
  type ReviewVisibilityInput,
} from './reviews.schemas.js';

/** Reviews in the admin panel (SRS 14, ADM-08, REV-04). Admins only. */
@RequireAdmin()
@Controller('admin/reviews')
export class AdminReviewsController {
  constructor(private readonly reviews: AdminReviewsService) {}

  @Patch(':id')
  setVisibility(
    @CurrentAuthUser() admin: AuthUser,
    @Param('id') id: string,
    @Body({ schema: reviewVisibilitySchema }) body: ReviewVisibilityInput,
  ): Promise<AdminReviewResponse> {
    return this.reviews.setHidden(admin.id, id, body.isHidden);
  }
}
