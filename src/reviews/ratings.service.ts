import { Injectable } from '@nestjs/common';
import type { EntityManager, SelectQueryBuilder } from 'typeorm';
import { ServicesService } from '../services/services.service.js';
import { UsersService } from '../users/users.service.js';
import { Review } from './review.entity.js';

/** Keys for `pg_advisory_xact_lock(namespace, hashtext(id))`. */
const LOCK_MEMBER_RATING = 1101;
const LOCK_SERVICE_RATING = 1102;

interface Rating {
  ratingAvg: number;
  ratingCount: number;
}

/**
 * Member and service ratings (REV-05, REV-06, SRV-09). Always recalculated
 * from scratch (AVG and COUNT of the visible reviews), never incremented, so
 * they can't drift; hidden reviews don't count.
 *
 * Two reviews of the same member at once: each takes a transaction-scoped
 * advisory lock for that member before it counts, so the second one counts
 * after the first commits and sees both reviews (READ COMMITTED takes a new
 * snapshot per statement). The lock order is always member, then service.
 */
@Injectable()
export class RatingsService {
  constructor(
    private readonly users: UsersService,
    private readonly services: ServicesService,
  ) {}

  /** Recalculate everything this review counts for, in the caller's transaction. */
  async recalculate(
    manager: EntityManager,
    review: Pick<Review, 'revieweeId' | 'serviceId' | 'reviewerRole'>,
  ): Promise<void> {
    await lock(manager, LOCK_MEMBER_RATING, review.revieweeId);
    const member = await average(
      visible(manager).andWhere('review.revieweeId = :id', {
        id: review.revieweeId,
      }),
    );
    await this.users.updateRating(
      manager,
      review.revieweeId,
      member.ratingAvg,
      member.ratingCount,
    );

    // REV-05: only the receivers' reviews rate the service.
    if (review.reviewerRole !== 'RECEIVER') return;
    await lock(manager, LOCK_SERVICE_RATING, review.serviceId);
    const service = await average(
      visible(manager)
        .andWhere('review.serviceId = :id', { id: review.serviceId })
        .andWhere(`review.reviewerRole = 'RECEIVER'`),
    );
    await this.services.updateRating(
      manager,
      review.serviceId,
      service.ratingAvg,
      service.ratingCount,
    );
  }
}

async function lock(
  manager: EntityManager,
  namespace: number,
  id: string,
): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock($1, hashtext($2))', [
    namespace,
    id,
  ]);
}

function visible(manager: EntityManager): SelectQueryBuilder<Review> {
  return manager
    .getRepository(Review)
    .createQueryBuilder('review')
    .where('review.isHidden = false');
}

/** 2 decimals, like the `rating_avg` columns; 0 with no reviews. */
async function average(qb: SelectQueryBuilder<Review>): Promise<Rating> {
  const row = await qb
    .select('COALESCE(ROUND(AVG(review.rating), 2), 0)', 'avg')
    .addSelect('COUNT(*)', 'count')
    .getRawOne<{ avg: string; count: string }>();
  return {
    ratingAvg: Number(row?.avg ?? 0),
    ratingCount: Number(row?.count ?? 0),
  };
}
