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
import { Category } from '../categories/category.entity.js';
import type { ServiceType } from '../pricing/pricing.constants.js';
import { Service } from '../services/service.entity.js';
import { User } from '../users/user.entity.js';
import type { BookingStatus, CancelledBy } from './bookings.constants.js';

/**
 * A booking (SRS 9.7). The service columns are a snapshot taken at booking
 * time, so later edits of the service never change it (SRV-04). The points
 * move only through WalletService, in the same transaction as the status.
 */
@Entity('bookings')
@Check(
  'chk_bookings_status',
  `"status" IN ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'DELIVERED', 'COMPLETED', 'DISPUTED', 'RESOLVED')`,
)
@Check(
  'chk_bookings_service_type',
  `"service_type" IN ('SESSION', 'DELIVERABLE')`,
)
@Check(
  'chk_bookings_cancelled_by',
  `"cancelled_by" IS NULL OR "cancelled_by" IN ('RECEIVER', 'PROVIDER', 'SYSTEM')`,
)
// Nobody books their own service (9.3 #1, ERD 9).
@Check('chk_bookings_sides', '"receiver_id" <> "provider_id"')
@Check('chk_bookings_price', '"price_points" >= 1')
@Check('chk_bookings_change_requests', '"change_requests_count" >= 0')
// One open booking per service and receiver (BOOK-16), even under concurrent requests.
@Index('uq_bookings_open_per_service', ['serviceId', 'receiverId'], {
  unique: true,
  where: `"status" IN ('PENDING', 'ACCEPTED', 'DELIVERED', 'DISPUTED')`,
})
// The scheduled jobs (9.9).
@Index('idx_bookings_status_expires', ['status', 'expiresAt'])
@Index('idx_bookings_status_auto_complete', ['status', 'autoCompleteAt'])
@Index('idx_bookings_status_scheduled', ['status', 'scheduledAt'])
// "My bookings", as receiver and as provider (BOOK-17).
@Index('idx_bookings_receiver_created', ['receiverId', 'createdAt'])
@Index('idx_bookings_provider_created', ['providerId', 'createdAt'])
export class Booking {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'service_id', type: 'uuid' })
  serviceId!: string;

  @ManyToOne(() => Service)
  @JoinColumn({
    name: 'service_id',
    foreignKeyConstraintName: 'fk_bookings_service',
  })
  service?: Relation<Service>;

  @Column({ name: 'receiver_id', type: 'uuid' })
  receiverId!: string;

  @ManyToOne(() => User)
  @JoinColumn({
    name: 'receiver_id',
    foreignKeyConstraintName: 'fk_bookings_receiver',
  })
  receiver?: Relation<User>;

  @Column({ name: 'provider_id', type: 'uuid' })
  providerId!: string;

  @ManyToOne(() => User)
  @JoinColumn({
    name: 'provider_id',
    foreignKeyConstraintName: 'fk_bookings_provider',
  })
  provider?: Relation<User>;

  /** Snapshot. */
  @Column({ name: 'category_id', type: 'uuid' })
  categoryId!: string;

  @ManyToOne(() => Category)
  @JoinColumn({
    name: 'category_id',
    foreignKeyConstraintName: 'fk_bookings_category',
  })
  category?: Relation<Category>;

  /** Snapshot. */
  @Column({ name: 'service_title', type: 'varchar', length: 100 })
  serviceTitle!: string;

  /** Snapshot. */
  @Column({ name: 'service_type', type: 'varchar', length: 12 })
  serviceType!: ServiceType;

  /** Snapshot, sessions only. */
  @Column({ name: 'duration_minutes', type: 'int', nullable: true })
  durationMinutes!: number | null;

  /** Snapshot, deliverables only. */
  @Column({ name: 'delivery_days', type: 'int', nullable: true })
  deliveryDays!: number | null;

  /** The fixed price P, snapshot at booking time. */
  @Column({ name: 'price_points', type: 'int' })
  pricePoints!: number;

  /** The receiver's request (10-500 characters). */
  @Column({ type: 'varchar', length: 500 })
  note!: string;

  @Column({ type: 'varchar', length: 10, default: 'PENDING' })
  status!: BookingStatus;

  /** Session agreed date, set by the provider (BOOK-07). */
  @Column({ name: 'scheduled_at', type: 'timestamptz', nullable: true })
  scheduledAt!: Date | null;

  /** Deliverable deadline (BOOK-08, BOOK-13). */
  @Column({ name: 'due_at', type: 'timestamptz', nullable: true })
  dueAt!: Date | null;

  @Column({
    name: 'delivery_note',
    type: 'varchar',
    length: 1000,
    nullable: true,
  })
  deliveryNote!: string | null;

  @Column({ name: 'delivery_links', type: 'jsonb', default: () => "'[]'" })
  deliveryLinks!: string[];

  @Column({ name: 'change_requests_count', type: 'int', default: 0 })
  changeRequestsCount!: number;

  @Column({
    name: 'last_change_request_note',
    type: 'varchar',
    length: 1000,
    nullable: true,
  })
  lastChangeRequestNote!: string | null;

  @Column({
    name: 'decline_reason',
    type: 'varchar',
    length: 300,
    nullable: true,
  })
  declineReason!: string | null;

  @Column({ name: 'cancelled_by', type: 'varchar', length: 10, nullable: true })
  cancelledBy!: CancelledBy | null;

  /** `EXPIRED` when the system cancelled it. */
  @Column({
    name: 'cancel_reason',
    type: 'varchar',
    length: 300,
    nullable: true,
  })
  cancelReason!: string | null;

  /** Created + 48h: when a PENDING booking is cancelled automatically (BOOK-04). */
  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  /** Delivered + 72h (BOOK-12). Cleared when the timer stops (change request). */
  @Column({ name: 'auto_complete_at', type: 'timestamptz', nullable: true })
  autoCompleteAt!: Date | null;

  /** The session reminder (9.9) was sent for the current `scheduledAt`. Internal only. */
  @Column({ name: 'reminder_sent_at', type: 'timestamptz', nullable: true })
  reminderSentAt!: Date | null;

  @Column({ name: 'accepted_at', type: 'timestamptz', nullable: true })
  acceptedAt!: Date | null;

  @Column({ name: 'delivered_at', type: 'timestamptz', nullable: true })
  deliveredAt!: Date | null;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt!: Date | null;

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
