import type { BookingRole } from '../bookings/bookings.constants.js';
import type { User } from '../users/user.entity.js';
import { toUserSummary, type UserSummary } from '../users/user-summary.js';
import type { Review } from './review.entity.js';

/** OpenAPI `Review`: public (REV-07), shows the reviewer's name and photo. */
export interface ReviewResponse {
  id: string;
  bookingId: string;
  serviceId: string;
  reviewerRole: BookingRole;
  reviewer: UserSummary;
  rating: number;
  comment: string | null;
  createdAt: Date;
}

/** OpenAPI `AdminReview`: plus whether it is hidden. */
export interface AdminReviewResponse extends ReviewResponse {
  isHidden: boolean;
}

/** A review loaded with its reviewer. */
export type ReviewWithReviewer = Review & { reviewer: User };

export function toReview(review: ReviewWithReviewer): ReviewResponse {
  return {
    id: review.id,
    bookingId: review.bookingId,
    serviceId: review.serviceId,
    reviewerRole: review.reviewerRole,
    reviewer: toUserSummary(review.reviewer),
    rating: review.rating,
    comment: review.comment,
    createdAt: review.createdAt,
  };
}

export function toAdminReview(review: ReviewWithReviewer): AdminReviewResponse {
  return { ...toReview(review), isHidden: review.isHidden };
}
