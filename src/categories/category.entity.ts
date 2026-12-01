import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { CategoryIcon } from './categories.constants.js';

@Entity('categories')
@Check('chk_categories_base_rate', '"base_rate" >= 1')
@Check('chk_categories_base_points', '"base_points" >= 1')
@Check('chk_categories_min_points', '"min_points" >= 1')
@Check('chk_categories_max_points', '"max_points" >= "min_points"')
// SRS 6.2 (v1.4.2): the 10 icon keys of the design, and the slug format.
@Check(
  'chk_categories_icon',
  `"icon" IN ('design', 'programming', 'languages', 'music', 'cooking', 'business', 'digital-marketing', 'voice-over', 'ai-services', 'general')`,
)
@Check('chk_categories_slug', `"slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`)
// Stable links such as /skills?category=design.
@Index('uq_categories_slug', ['slug'], { unique: true })
// Exactly one "Other" category (CAT-03).
@Index('uq_categories_is_other', ['isOther'], {
  unique: true,
  where: '"is_other" = true',
})
export class Category {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'name_ar', type: 'varchar', length: 50, unique: true })
  nameAr!: string;

  @Column({ name: 'name_en', type: 'varchar', length: 50, unique: true })
  nameEn!: string;

  /**
   * Stable id for links (SRS 6.2). Never changes after creation: TypeORM
   * leaves it out of every UPDATE (`update: false`).
   */
  @Column({ type: 'varchar', length: 50, update: false })
  slug!: string;

  /** One of CATEGORY_ICONS (no image URLs). */
  @Column({ type: 'varchar', default: 'general' })
  icon!: CategoryIcon;

  /** Session pricing: points for 1 hour at beginner level. */
  @Column({ name: 'base_rate', type: 'int' })
  baseRate!: number;

  /** Deliverable pricing: points for a simple deliverable. */
  @Column({ name: 'base_points', type: 'int' })
  basePoints!: number;

  @Column({ name: 'min_points', type: 'int' })
  minPoints!: number;

  @Column({ name: 'max_points', type: 'int' })
  maxPoints!: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ name: 'is_other', type: 'boolean', default: false })
  isOther!: boolean;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
