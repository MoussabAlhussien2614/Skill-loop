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
import { CategorySuggestion } from '../categories/category-suggestion.entity.js';
import { Category } from '../categories/category.entity.js';
import type {
  Complexity,
  ServiceType,
  SessionLevel,
} from '../pricing/pricing.constants.js';
import { User } from '../users/user.entity.js';
import type { SessionMode, ServiceStatus } from './services.constants.js';

const decimalToNumber = {
  to: (value: number) => value,
  from: (value: string | null) => (value === null ? null : Number(value)),
};

/**
 * A service a member offers (SRS 7.2). Never deleted: "delete" = ARCHIVED
 * (SRV-08). The type never changes (SRV-05), and the CHECKs keep the session
 * columns for sessions and the deliverable columns for deliverables (ERD 9).
 */
@Entity('services')
@Check('chk_services_type', `"type" IN ('SESSION', 'DELIVERABLE')`)
@Check('chk_services_status', `"status" IN ('ACTIVE', 'PAUSED', 'ARCHIVED')`)
@Check(
  'chk_services_level',
  `"level" IS NULL OR "level" IN ('BEGINNER', 'INTERMEDIATE', 'EXPERT')`,
)
@Check(
  'chk_services_mode',
  `"mode" IS NULL OR "mode" IN ('ONLINE', 'IN_PERSON', 'BOTH')`,
)
@Check(
  'chk_services_complexity',
  `"complexity" IS NULL OR "complexity" IN ('SIMPLE', 'MEDIUM', 'COMPLEX')`,
)
@Check(
  'chk_services_type_fields',
  `("type" = 'SESSION' AND "duration_minutes" IS NOT NULL AND "level" IS NOT NULL AND "mode" IS NOT NULL AND "delivery_days" IS NULL AND "complexity" IS NULL) OR ("type" = 'DELIVERABLE' AND "delivery_days" IS NOT NULL AND "complexity" IS NOT NULL AND "duration_minutes" IS NULL AND "level" IS NULL AND "mode" IS NULL)`,
)
// The allowed lengths (60 / 120) are a setting, so the database only refuses nonsense.
@Check(
  'chk_services_duration',
  `"duration_minutes" IS NULL OR "duration_minutes" > 0`,
)
@Check(
  'chk_services_delivery_days',
  `"delivery_days" IS NULL OR "delivery_days" BETWEEN 1 AND 30`,
)
@Check('chk_services_points', `"price_points" >= 1 AND "suggested_points" >= 1`)
@Check(
  'chk_services_other',
  `("custom_category_name" IS NULL) = ("suggestion_id" IS NULL)`,
)
@Check(
  'chk_services_counters',
  `"rating_count" >= 0 AND "completed_count" >= 0`,
)
// Search: active services by category (ERD 9).
@Index('idx_services_status_category', ['status', 'categoryId'])
// "My services" and the active-services count (SRV-10).
@Index('idx_services_provider_status', ['providerId', 'status'])
// Search sorted by newest.
@Index('idx_services_status_created', ['status', 'createdAt'])
export class Service {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'provider_id', type: 'uuid' })
  providerId!: string;

  @ManyToOne(() => User)
  @JoinColumn({
    name: 'provider_id',
    foreignKeyConstraintName: 'fk_services_provider',
  })
  provider?: Relation<User>;

  @Column({ name: 'category_id', type: 'uuid' })
  categoryId!: string;

  @ManyToOne(() => Category)
  @JoinColumn({
    name: 'category_id',
    foreignKeyConstraintName: 'fk_services_category',
  })
  category?: Relation<Category>;

  /** Only for the "Other" category (CAT-04). */
  @Column({
    name: 'custom_category_name',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  customCategoryName!: string | null;

  /** Only for the "Other" category: the suggestion this name counted towards. */
  @Column({ name: 'suggestion_id', type: 'uuid', nullable: true })
  suggestionId!: string | null;

  @ManyToOne(() => CategorySuggestion)
  @JoinColumn({
    name: 'suggestion_id',
    foreignKeyConstraintName: 'fk_services_suggestion',
  })
  suggestion?: Relation<CategorySuggestion>;

  @Column({ type: 'varchar', length: 100 })
  title!: string;

  @Column({ type: 'text' })
  description!: string;

  @Column({ type: 'varchar', length: 12 })
  type!: ServiceType;

  @Column({ name: 'duration_minutes', type: 'int', nullable: true })
  durationMinutes!: number | null;

  @Column({ type: 'varchar', length: 12, nullable: true })
  level!: SessionLevel | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  mode!: SessionMode | null;

  @Column({ name: 'delivery_days', type: 'int', nullable: true })
  deliveryDays!: number | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  complexity!: Complexity | null;

  @Column({ name: 'price_points', type: 'int' })
  pricePoints!: number;

  /** What the formula suggested when the price was last set. */
  @Column({ name: 'suggested_points', type: 'int' })
  suggestedPoints!: number;

  @Column({ type: 'varchar', length: 10, default: 'ACTIVE' })
  status!: ServiceStatus;

  /** Set when an admin archives (7.3). The admin endpoint is not built yet. */
  @Column({
    name: 'archived_reason',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  archivedReason!: string | null;

  /** The owner or an admin. */
  @Column({ name: 'archived_by', type: 'uuid', nullable: true })
  archivedBy!: string | null;

  @ManyToOne(() => User)
  @JoinColumn({
    name: 'archived_by',
    foreignKeyConstraintName: 'fk_services_archived_by',
  })
  archiver?: Relation<User>;

  /** From receivers' visible reviews (REV-05), recalculated by reviews. */
  @Column({
    name: 'rating_avg',
    type: 'decimal',
    precision: 3,
    scale: 2,
    default: 0,
    transformer: decimalToNumber,
  })
  ratingAvg!: number;

  @Column({ name: 'rating_count', type: 'int', default: 0 })
  ratingCount!: number;

  @Column({ name: 'completed_count', type: 'int', default: 0 })
  completedCount!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
