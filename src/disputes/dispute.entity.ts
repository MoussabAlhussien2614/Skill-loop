import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { Booking } from '../bookings/booking.entity.js';
import { User } from '../users/user.entity.js';
import type {
  DisputeDecision,
  DisputeReason,
  DisputeStatus,
} from './disputes.constants.js';

/**
 * A dispute on a booking (SRS 10.2). One per booking. The image columns hold
 * storage keys, never URLs: links are signed for each read (NFR-04).
 */
@Entity('disputes')
@Check(
  'chk_disputes_reason',
  `"reason" IN ('PROVIDER_NO_SHOW', 'NOT_DELIVERED', 'POOR_QUALITY', 'NOT_AS_DESCRIBED', 'OTHER')`,
)
@Check('chk_disputes_status', `"status" IN ('OPEN', 'RESOLVED')`)
@Check(
  'chk_disputes_decision',
  `"decision" IS NULL OR "decision" IN ('REFUND_RECEIVER', 'PAY_PROVIDER', 'SPLIT')`,
)
@Check(
  'chk_disputes_percent',
  `"receiver_percent" IS NULL OR "receiver_percent" BETWEEN 0 AND 100`,
)
// DISP-07: the decision and the percentage always agree.
@Check(
  'chk_disputes_decision_percent',
  `"decision" IS NULL OR ("decision" = 'REFUND_RECEIVER' AND "receiver_percent" = 100) OR ("decision" = 'PAY_PROVIDER' AND "receiver_percent" = 0) OR ("decision" = 'SPLIT' AND "receiver_percent" BETWEEN 1 AND 99)`,
)
// RESOLVED exactly when a decision was made.
@Check(
  'chk_disputes_resolved',
  `("status" = 'RESOLVED') = ("decision" IS NOT NULL AND "receiver_percent" IS NOT NULL AND "resolved_at" IS NOT NULL)`,
)
// The admin queue: open disputes, oldest first (ADM-04).
@Index('idx_disputes_status_created', ['status', 'createdAt'])
export class Dispute {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** One dispute per booking (DISP-01), even under concurrent requests. */
  @Column({ name: 'booking_id', type: 'uuid', unique: true })
  bookingId!: string;

  @ManyToOne(() => Booking)
  @JoinColumn({
    name: 'booking_id',
    foreignKeyConstraintName: 'fk_disputes_booking',
  })
  booking?: Relation<Booking>;

  /** The receiver. */
  @Column({ name: 'opened_by', type: 'uuid' })
  openedBy!: string;

  @ManyToOne(() => User)
  @JoinColumn({
    name: 'opened_by',
    foreignKeyConstraintName: 'fk_disputes_opened_by',
  })
  opener?: Relation<User>;

  @Column({ type: 'varchar', length: 20 })
  reason!: DisputeReason;

  @Column({ type: 'varchar', length: 2000 })
  description!: string;

  /** Storage keys of the receiver's images (max 5). */
  @Column({ name: 'receiver_images', type: 'jsonb', default: () => "'[]'" })
  receiverImages!: string[];

  @Column({
    name: 'provider_response',
    type: 'varchar',
    length: 2000,
    nullable: true,
  })
  providerResponse!: string | null;

  /** Storage keys of the provider's images (max 5). */
  @Column({ name: 'provider_images', type: 'jsonb', default: () => "'[]'" })
  providerImages!: string[];

  @Column({
    name: 'provider_responded_at',
    type: 'timestamptz',
    nullable: true,
  })
  providerRespondedAt!: Date | null;

  @Column({ type: 'varchar', length: 10, default: 'OPEN' })
  status!: DisputeStatus;

  @Column({ type: 'varchar', length: 20, nullable: true })
  decision!: DisputeDecision | null;

  @Column({ name: 'receiver_percent', type: 'int', nullable: true })
  receiverPercent!: number | null;

  /** Visible to both sides (DISP-08). */
  @Column({ name: 'admin_note', type: 'varchar', length: 1000, nullable: true })
  adminNote!: string | null;

  @Column({ name: 'resolved_by', type: 'uuid', nullable: true })
  resolvedBy!: string | null;

  @ManyToOne(() => User)
  @JoinColumn({
    name: 'resolved_by',
    foreignKeyConstraintName: 'fk_disputes_resolved_by',
  })
  resolver?: Relation<User> | null;

  @Column({ name: 'resolved_at', type: 'timestamptz', nullable: true })
  resolvedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
