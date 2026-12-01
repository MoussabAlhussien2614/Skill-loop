import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { AdminActionsService } from '../admin-actions/admin-actions.service.js';
import { RatingsService } from './ratings.service.js';
import { Review } from './review.entity.js';
import {
  toAdminReview,
  type AdminReviewResponse,
  type ReviewWithReviewer,
} from './reviews.responses.js';
import { notFound } from './reviews.service.js';

/** Hiding reviews in the admin panel (REV-04, ADM-08). */
@Injectable()
export class AdminReviewsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly ratings: RatingsService,
    private readonly adminActions: AdminActionsService,
  ) {}

  /**
   * PATCH /admin/reviews/{id}. Hiding or unhiding recalculates the ratings the
   * review counts for, in the same transaction; setting the same value again
   * changes nothing.
   */
  async setHidden(
    adminId: string,
    reviewId: string,
    isHidden: boolean,
  ): Promise<AdminReviewResponse> {
    if (!z.uuid().safeParse(reviewId).success) throw notFound();
    await this.dataSource.transaction(async (manager) => {
      const review = await manager.getRepository(Review).findOne({
        where: { id: reviewId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!review) throw notFound();
      if (review.isHidden === isHidden) return;
      await manager.update(Review, { id: reviewId }, { isHidden });
      await this.ratings.recalculate(manager, review);
      await this.adminActions.log(manager, {
        adminId,
        action: isHidden ? 'REVIEW_HIDDEN' : 'REVIEW_UNHIDDEN',
        targetType: 'review',
        targetId: reviewId,
        details: { bookingId: review.bookingId },
      });
    });
    const review = (await this.dataSource.getRepository(Review).findOne({
      where: { id: reviewId },
      relations: { reviewer: true },
    })) as ReviewWithReviewer;
    return toAdminReview(review);
  }
}
