import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Permissions, Public } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import {
  pageQuerySchema,
  type Page,
  type PageQuery,
} from '../common/pagination.js';
import type { ReviewResponse } from './reviews.responses.js';
import {
  createReviewSchema,
  type CreateReviewInput,
} from './reviews.schemas.js';
import { ReviewsService } from './reviews.service.js';

/**
 * Reviews (SRS 11.3). Writing needs a login and a side of the booking (checked
 * in the service, as bookings does); the two lists are public (REV-07).
 */
@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Permissions(Permission.REVIEW_CREATE)
  @Post('bookings/:id/review')
  create(
    @CurrentAuthUser() user: AuthUser,
    @Param('id') bookingId: string,
    @Body({ schema: createReviewSchema }) body: CreateReviewInput,
  ): Promise<ReviewResponse> {
    return this.reviews.create(user.id, bookingId, body);
  }

  @Public()
  @Get('users/:id/reviews')
  listForMember(
    @Param('id') memberId: string,
    @Query({ schema: pageQuerySchema }) query: PageQuery,
  ): Promise<Page<ReviewResponse>> {
    return this.reviews.listForMember(memberId, query);
  }

  @Public()
  @Get('services/:id/reviews')
  listForService(
    @Param('id') serviceId: string,
    @Query({ schema: pageQuerySchema }) query: PageQuery,
  ): Promise<Page<ReviewResponse>> {
    return this.reviews.listForService(serviceId, query);
  }
}
