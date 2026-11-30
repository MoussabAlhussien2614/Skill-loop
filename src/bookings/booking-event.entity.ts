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
import { User } from '../users/user.entity.js';
import { Booking } from './booking.entity.js';
import type {
  ActorRole,
  BookingEventAction,
  BookingStatus,
} from './bookings.constants.js';

const STATUS_LIST = `'PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'DELIVERED', 'COMPLETED', 'DISPUTED', 'RESOLVED'`;

/** One line of the booking history (SRS 9.8, BOOK-15): the main evidence in disputes. */
@Entity('booking_events')
@Check(
  'chk_booking_events_from_status',
  `"from_status" IS NULL OR "from_status" IN (${STATUS_LIST})`,
)
@Check('chk_booking_events_to_status', `"to_status" IN (${STATUS_LIST})`)
@Check(
  'chk_booking_events_actor_role',
  `"actor_role" IN ('RECEIVER', 'PROVIDER', 'SYSTEM', 'ADMIN')`,
)
// The history of one booking, oldest first.
@Index('idx_booking_events_booking_created', ['bookingId', 'createdAt'])
export class BookingEvent {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'booking_id', type: 'uuid' })
  bookingId!: string;

  @ManyToOne(() => Booking)
  @JoinColumn({
    name: 'booking_id',
    foreignKeyConstraintName: 'fk_booking_events_booking',
  })
  booking?: Relation<Booking>;

  @Column({ type: 'varchar', length: 30 })
  action!: BookingEventAction;

  /** Null for CREATED. */
  @Column({ name: 'from_status', type: 'varchar', length: 10, nullable: true })
  fromStatus!: BookingStatus | null;

  @Column({ name: 'to_status', type: 'varchar', length: 10 })
  toStatus!: BookingStatus;

  /** Null for the system. */
  @Column({ name: 'actor_id', type: 'uuid', nullable: true })
  actorId!: string | null;

  @ManyToOne(() => User)
  @JoinColumn({
    name: 'actor_id',
    foreignKeyConstraintName: 'fk_booking_events_actor',
  })
  actor?: Relation<User> | null;

  @Column({ name: 'actor_role', type: 'varchar', length: 10 })
  actorRole!: ActorRole;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  note!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
