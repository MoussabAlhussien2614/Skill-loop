import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  JoinColumn,
  ManyToOne,
  Unique,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { Payment } from '../payments/payment.entity.js';
import { User } from '../users/user.entity.js';

export type WalletTransactionType =
  | 'WELCOME_BONUS'
  | 'FIRST_SERVICE_BONUS'
  | 'VERIFIED_BADGE_BONUS'
  | 'PURCHASE'
  | 'BOOKING_HOLD'
  | 'BOOKING_REFUND'
  | 'BOOKING_PAYMENT'
  | 'BOOKING_EARNING'
  | 'DISPUTE_REFUND'
  | 'DISPUTE_EARNING'
  | 'ADMIN_ADJUSTMENT';

/** The one-time gifts (WAL-R5, SRS 3.8): the same list as the uq_wallet_gift_once index. */
export const GIFT_TRANSACTION_TYPES = [
  'WELCOME_BONUS',
  'FIRST_SERVICE_BONUS',
  'VERIFIED_BADGE_BONUS',
] as const satisfies readonly WalletTransactionType[];

@Entity('wallet_transactions')
@Check(
  'chk_wallet_transactions_type',
  `"type" IN ('WELCOME_BONUS','FIRST_SERVICE_BONUS','VERIFIED_BADGE_BONUS','PURCHASE','BOOKING_HOLD','BOOKING_REFUND','BOOKING_PAYMENT','BOOKING_EARNING','DISPUTE_REFUND','DISPUTE_EARNING','ADMIN_ADJUSTMENT')`,
)
// Each gift is granted once per account (WAL-R5).
@Index('uq_wallet_gift_once', ['userId', 'type'], {
  unique: true,
  where: `"type" IN ('WELCOME_BONUS','FIRST_SERVICE_BONUS','VERIFIED_BADGE_BONUS')`,
})
// Points never move twice for the same booking, type and user (WAL-R5).
@Index('uq_wallet_booking_type_user', ['bookingId', 'type', 'userId'], {
  unique: true,
  where: '"booking_id" IS NOT NULL',
})
@Index('idx_wallet_user_created', ['userId', 'createdAt'])
// One payment never adds points twice (PAY-R4).
@Unique('uq_wallet_transactions_payment', ['paymentId'])
export class WalletTransaction {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User)
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'fk_wallet_transactions_user',
  })
  user?: User;

  @Column({ type: 'varchar', length: 30 })
  type!: WalletTransactionType;

  @Column({ name: 'available_change', type: 'int' })
  availableChange!: number;

  @Column({ name: 'held_change', type: 'int' })
  heldChange!: number;

  @Column({ name: 'available_after', type: 'int' })
  availableAfter!: number;

  @Column({ name: 'held_after', type: 'int' })
  heldAfter!: number;

  /** Plain uuid for now: the bookings table (and its foreign key) comes in the Bookings feature. */
  @Column({ name: 'booking_id', type: 'uuid', nullable: true })
  bookingId!: string | null;

  /** The purchase, for PURCHASE (SRS 12.3). */
  @Column({ name: 'payment_id', type: 'uuid', nullable: true })
  paymentId!: string | null;

  @ManyToOne(() => Payment)
  @JoinColumn({
    name: 'payment_id',
    foreignKeyConstraintName: 'fk_wallet_transactions_payment',
  })
  payment?: Relation<Payment>;

  @Column({ type: 'varchar', length: 300, nullable: true })
  note!: string | null;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
