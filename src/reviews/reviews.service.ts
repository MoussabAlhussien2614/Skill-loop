import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, QueryFailedError } from 'typeorm';
import { z } from 'zod';
import { isReviewable, reviewWindowOpen } from '../bookings/booking-rules.js';
import { BOOKING_SETTINGS } from '../bookings/bookings.constants.js';
import { roleOf } from '../bookings/bookings.responses.js';
import { BookingsService } from '../bookings/bookings.service.js';
import { AppException } from '../common/app.exception.js';
import {
  pageOf,
  skipTake,
  type Page,
  type PageQuery,
} from '../common/pagination.js';
import { ServicesService } from '../services/services.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { User } from '../users/user.entity.js';
import { RatingsService } from './ratings.service.js';
import { Review } from './review.entity.js';
import {
  toReview,
  type ReviewResponse,
  type ReviewWithReviewer,
} from './reviews.responses.js';
import type { CreateReviewInput } from './reviews.schemas.js';

const UNIQUE_REVIEW = 'uq_reviews_booking_reviewer';

/**
 * Reviews (SRS 11): write one (either side of a finished booking, once,
 * inside the window) and the two public lists. Hiding is AdminReviewsService.
 */
@Injectable()
export class ReviewsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly bookings: BookingsService,
    private readonly services: ServicesService,
    private readonly settings: SettingsService,
    private readonly ratings: RatingsService,
  ) {}

  /**
   * POST /bookings/{id}/review (REV-01..03, REV-05, REV-06). The reviewee,
   * the role and the service come from the booking, never from the body.
   * Finished bookings never change status again, so no booking lock is needed;
   * `UNIQUE(booking_id, reviewer_id)` settles two requests at once.
   */
  async create(
    userId: string,
    bookingId: string,
    input: CreateReviewInput,
  ): Promise<ReviewResponse> {
    const booking = await this.bookings.findWithSides(bookingId);
    if (!booking) throw notFound();
    const role = roleOf(booking, userId);
    if (!role) throw forbidden();
    if (!isReviewable(booking)) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'INVALID_STATE_TRANSITION',
        'Only a completed or resolved booking can be reviewed',
      );
    }
    const repo = this.dataSource.getRepository(Review);
    if (await repo.existsBy({ bookingId, reviewerId: userId })) {
      throw alreadyReviewed();
    }
    const [endedAt, windowDays] = await Promise.all([
      this.bookings.endedAt(booking),
      this.settings.getNumber(BOOKING_SETTINGS.reviewWindowDays),
    ]);
    if (!reviewWindowOpen(endedAt, windowDays, new Date())) {
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'REVIEW_WINDOW_CLOSED',
        `Reviews can be written within ${windowDays} days after the booking ends`,
      );
    }

    const [reviewer, reviewee] =
      role === 'RECEIVER'
        ? [booking.receiver, booking.provider]
        : [booking.provider, booking.receiver];
    try {
      const review = await this.dataSource.transaction(async (manager) => {
        const saved = await manager.getRepository(Review).save(
          manager.getRepository(Review).create({
            bookingId,
            reviewerId: reviewer.id,
            revieweeId: reviewee.id,
            serviceId: booking.serviceId,
            reviewerRole: role,
            rating: input.rating,
            comment: input.comment,
          }),
        );
        await this.ratings.recalculate(manager, saved);
        return saved;
      });
      return toReview(Object.assign(review, { reviewer }));
    } catch (error) {
      if (isUniqueViolation(error, UNIQUE_REVIEW)) throw alreadyReviewed();
      throw error;
    }
  }

  /** GET /users/{id}/reviews (REV-07): what the member received, visible only, newest first. */
  async listForMember(
    memberId: string,
    query: PageQuery,
  ): Promise<Page<ReviewResponse>> {
    if (!z.uuid().safeParse(memberId).success) throw notFound();
    // A suspended member's profile is hidden, like their services (SRV-11).
    const visibleMember = await this.dataSource
      .getRepository(User)
      .existsBy({ id: memberId, status: 'ACTIVE' });
    if (!visibleMember) throw notFound();
    return this.page({ revieweeId: memberId, isHidden: false }, query);
  }

  /** GET /services/{id}/reviews (REV-05, REV-07): the receivers' visible reviews, newest first. */
  async listForService(
    serviceId: string,
    query: PageQuery,
  ): Promise<Page<ReviewResponse>> {
    await this.services.getPublic(serviceId); // 404 rules of GET /services/{id}
    return this.page(
      { serviceId, reviewerRole: 'RECEIVER', isHidden: false },
      query,
    );
  }

  private async page(
    where: Partial<
      Pick<Review, 'revieweeId' | 'serviceId' | 'reviewerRole' | 'isHidden'>
    >,
    query: PageQuery,
  ): Promise<Page<ReviewResponse>> {
    const [rows, total] = await this.dataSource
      .getRepository(Review)
      .findAndCount({
        where,
        relations: { reviewer: true },
        order: { createdAt: 'DESC', id: 'DESC' },
        ...skipTake(query),
      });
    return pageOf((rows as ReviewWithReviewer[]).map(toReview), total, query);
  }
}

function isUniqueViolation(error: unknown, constraint: string): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driver = error.driverError as { code?: string; constraint?: string };
  return driver.code === '23505' && driver.constraint === constraint;
}

export function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Not found');
}

function forbidden(): AppException {
  return new AppException(
    HttpStatus.FORBIDDEN,
    'FORBIDDEN',
    'You are not allowed to do this',
  );
}

function alreadyReviewed(): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    'ALREADY_REVIEWED',
    'You already reviewed this booking',
  );
}
