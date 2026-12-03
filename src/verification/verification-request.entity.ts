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
import { User } from '../users/user.entity.js';

export const VERIFICATION_STATUSES = [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'REVOKED',
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

/** One proof link (SRS 5.8.2): name 2-40 characters, https URL. */
export interface VerificationLink {
  name: string;
  url: string;
}

/** A verified badge request and its decision (SRS 5.8). */
@Entity('verification_requests')
@Check(
  'chk_verification_requests_status',
  `"status" IN ('PENDING', 'APPROVED', 'REJECTED', 'REVOKED')`,
)
// One pending request per member (VER-02), even under concurrent requests.
@Index('uq_verification_requests_pending', ['userId'], {
  unique: true,
  where: `"status" = 'PENDING'`,
})
// The admin queue: by status, oldest first.
@Index('idx_verification_requests_status_created', ['status', 'createdAt'])
// The member's latest request.
@Index('idx_verification_requests_user_created', ['userId', 'createdAt'])
export class VerificationRequest {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User)
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'fk_verification_requests_user',
  })
  user?: Relation<User>;

  /** 1-5 proof links. */
  @Column({ type: 'jsonb' })
  links!: VerificationLink[];

  @Column({ type: 'varchar', length: 500, nullable: true })
  note!: string | null;

  @Column({ type: 'varchar', length: 10, default: 'PENDING' })
  status!: VerificationStatus;

  /** Required on reject, 10-500 characters. */
  @Column({
    name: 'review_reason',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  reviewReason!: string | null;

  @Column({ name: 'reviewed_by', type: 'uuid', nullable: true })
  reviewedBy!: string | null;

  @ManyToOne(() => User)
  @JoinColumn({
    name: 'reviewed_by',
    foreignKeyConstraintName: 'fk_verification_requests_reviewed_by',
  })
  reviewer?: Relation<User> | null;

  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt!: Date | null;

  @Column({
    name: 'revoked_reason',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  revokedReason!: string | null;

  @Column({ name: 'revoked_by', type: 'uuid', nullable: true })
  revokedBy!: string | null;

  @ManyToOne(() => User)
  @JoinColumn({
    name: 'revoked_by',
    foreignKeyConstraintName: 'fk_verification_requests_revoked_by',
  })
  revoker?: Relation<User> | null;

  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true })
  revokedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
