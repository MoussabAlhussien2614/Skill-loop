import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { Booking } from '../bookings/booking.entity.js';
import type { BookingRole } from '../bookings/bookings.constants.js';
import { Service } from '../services/service.entity.js';
import { User } from '../users/user.entity.js';

/**
 * A review of the other side of a booking (SRS 11.2). One per side per
 * booking (REV-01). Members can't edit or delete it; the admin hides it
 * (REV-04), and hidden reviews leave the lists and the averages.
 */
@Entity('reviews')
@Check('chk_reviews_rating', `"rating" BETWEEN 1 AND 5`)
@Check(
  'chk_reviews_reviewer_role',
  `"reviewer_role" IN ('RECEIVER', 'PROVIDER')`,
)
@Check('chk_reviews_not_self', `"reviewer_id" <> "reviewee_id"`)
// REV-01: one review per side, even under concurrent requests.
@Index('uq_reviews_booking_reviewer', ['bookingId', 'reviewerId'], {
  unique: true,
})
// GET /users/{id}/reviews and the member average: visible reviews, newest first.
@Index('idx_reviews_reviewee_visible', ['revieweeId', 'createdAt'], {
  where: '"is_hidden" = false',
})
// GET /services/{id}/reviews and the service average: receivers' visible reviews (REV-05).
@Index('idx_reviews_service_visible', ['serviceId', 'createdAt'], {
  where: `"is_hidden" = false AND "reviewer_role" = 'RECEIVER'`,
})
export class Review {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'booking_id', type: 'uuid' })
  bookingId!: string;

  @ManyToOne(() => Booking)
  @JoinColumn({
    name: 'booking_id',
    foreignKeyConstraintName: 'fk_reviews_booking',
  })
  booking?: Relation<Booking>;

  @Column({ name: 'reviewer_id', type: 'uuid' })
  reviewerId!: string;

  @ManyToOne(() => User)
  @JoinColumn({
    name: 'reviewer_id',
    foreignKeyConstraintName: 'fk_reviews_reviewer',
  })
  reviewer?: Relation<User>;

  @Column({ name: 'reviewee_id', type: 'uuid' })
  revieweeId!: string;

  @ManyToOne(() => User)
  @JoinColumn({
    name: 'reviewee_id',
    foreignKeyConstraintName: 'fk_reviews_reviewee',
  })
  reviewee?: Relation<User>;

  /** From the booking, so the service page can list its reviews. */
  @Column({ name: 'service_id', type: 'uuid' })
  serviceId!: string;

  @ManyToOne(() => Service)
  @JoinColumn({
    name: 'service_id',
    foreignKeyConstraintName: 'fk_reviews_service',
  })
  service?: Relation<Service>;

  /** RECEIVER reviews count for the service and the provider; PROVIDER reviews for the receiver. */
  @Column({ name: 'reviewer_role', type: 'varchar', length: 10 })
  reviewerRole!: BookingRole;

  @Column({ type: 'smallint' })
  rating!: number;

  @Column({ type: 'varchar', length: 500, nullable: true })
  comment!: string | null;

  @Column({ name: 'is_hidden', type: 'boolean', default: false })
  isHidden!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
