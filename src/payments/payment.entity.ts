import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { User } from '../users/user.entity.js';
import { PointPackage } from './point-package.entity.js';

export const PAYMENT_STATUSES = [
  'PENDING',
  'PAID',
  'FAILED',
  'EXPIRED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/**
 * A points purchase and its gateway status (SRS 12.7.3). Points, price and
 * currency are a snapshot of the package at the time of purchase.
 */
@Entity('payments')
@Check(
  'chk_payments_status',
  `"status" IN ('PENDING', 'PAID', 'FAILED', 'EXPIRED')`,
)
// Finds the payment when the webhook arrives; nullable until the gateway gives it.
@Unique('uq_payments_gateway_reference', ['gatewayReference'])
// The expiry job.
@Index('idx_payments_status_expires', ['status', 'expiresAt'])
// "My payments" and the purchase limit.
@Index('idx_payments_user_created', ['userId', 'createdAt'])
export class Payment {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'fk_payments_user' })
  user?: Relation<User>;

  @Column({ name: 'package_id', type: 'uuid' })
  packageId!: string;

  @ManyToOne(() => PointPackage)
  @JoinColumn({
    name: 'package_id',
    foreignKeyConstraintName: 'fk_payments_package',
  })
  package?: Relation<PointPackage>;

  @Column({ type: 'int' })
  points!: number;

  @Column({ name: 'price_cents', type: 'int' })
  priceCents!: number;

  @Column({ type: 'varchar', length: 3 })
  currency!: string;

  @Column({ type: 'varchar', length: 10, default: 'PENDING' })
  status!: PaymentStatus;

  /** Name of the payment company. */
  @Column({ type: 'varchar', length: 30 })
  gateway!: string;

  @Column({
    name: 'gateway_reference',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  gatewayReference!: string | null;

  /** Relative path on our site only, so it can't redirect elsewhere. */
  @Column({ name: 'return_to', type: 'varchar', length: 300, nullable: true })
  returnTo!: string | null;

  /** Proof the member accepted the no-refund terms (PAY-04). */
  @Column({ name: 'terms_accepted_at', type: 'timestamptz' })
  termsAcceptedAt!: Date;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt!: Date | null;

  @Column({ name: 'failed_at', type: 'timestamptz', nullable: true })
  failedAt!: Date | null;

  @Column({
    name: 'failure_reason',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  failureReason!: string | null;

  /** The last confirmation received, without card data. */
  @Column({ name: 'gateway_payload', type: 'jsonb', nullable: true })
  gatewayPayload!: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
