import {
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
import type {
  AdminActionName,
  AdminActionTarget,
} from './admin-actions.constants.js';

/**
 * One admin action (ADM-11, SRS 15 table 16): who did what, on which item,
 * when. Written in the same transaction as the change it describes, never
 * edited or deleted.
 */
@Entity('admin_actions')
// The history of one item (a category, a member...), newest first.
@Index('idx_admin_actions_target', ['targetType', 'targetId', 'createdAt'])
// Everything one admin did, newest first.
@Index('idx_admin_actions_admin', ['adminId', 'createdAt'])
export class AdminAction {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'admin_id', type: 'uuid' })
  adminId!: string;

  @ManyToOne(() => User)
  @JoinColumn({
    name: 'admin_id',
    foreignKeyConstraintName: 'fk_admin_actions_admin',
  })
  admin?: Relation<User>;

  /** e.g. CATEGORY_UPDATED, USER_SUSPENDED (admin-actions.constants.ts). */
  @Column({ type: 'varchar', length: 50 })
  action!: AdminActionName;

  /** e.g. category, user, review. */
  @Column({ name: 'target_type', type: 'varchar', length: 30 })
  targetType!: AdminActionTarget;

  /** Null when the target has no id (the settings). */
  @Column({ name: 'target_id', type: 'uuid', nullable: true })
  targetId!: string | null;

  /** Reason, and before / after values of what changed. */
  @Column({ type: 'jsonb', default: () => `'{}'` })
  details!: Record<string, unknown>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
