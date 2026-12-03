import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { User } from '../users/user.entity.js';
import { Category } from './category.entity.js';

export const SUGGESTION_STATUSES = [
  'PENDING',
  'APPROVED',
  'MERGED',
  'REJECTED',
] as const;
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];

/**
 * A category name members typed under "Other" (SRS 6.3, CAT-04). The same
 * name typed by many members is one row (`normalized_name`) with a counter.
 * The admin's approve / merge / reject (CAT-05) is not built yet.
 */
@Entity('category_suggestions')
@Check(
  'chk_category_suggestions_status',
  `"status" IN ('PENDING', 'APPROVED', 'MERGED', 'REJECTED')`,
)
@Check('chk_category_suggestions_request_count', '"request_count" >= 1')
export class CategorySuggestion {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** As the first member typed it. */
  @Column({ type: 'varchar', length: 50 })
  name!: string;

  /** Lowercase, trimmed, inner spaces collapsed: groups the same suggestion. */
  @Column({
    name: 'normalized_name',
    type: 'varchar',
    length: 50,
    unique: true,
  })
  normalizedName!: string;

  @Column({ name: 'request_count', type: 'int', default: 1 })
  requestCount!: number;

  @Column({ type: 'varchar', length: 10, default: 'PENDING' })
  status!: SuggestionStatus;

  /** Set when approved or merged: where the skills and services went. */
  @Column({ name: 'result_category_id', type: 'uuid', nullable: true })
  resultCategoryId!: string | null;

  @ManyToOne(() => Category)
  @JoinColumn({
    name: 'result_category_id',
    foreignKeyConstraintName: 'fk_category_suggestions_result_category',
  })
  resultCategory?: Relation<Category>;

  @Column({ name: 'reviewed_by', type: 'uuid', nullable: true })
  reviewedBy!: string | null;

  @ManyToOne(() => User)
  @JoinColumn({
    name: 'reviewed_by',
    foreignKeyConstraintName: 'fk_category_suggestions_reviewed_by',
  })
  reviewer?: Relation<User>;

  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
