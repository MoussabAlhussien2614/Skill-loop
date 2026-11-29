import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('categories')
@Check('chk_categories_base_rate', '"base_rate" >= 1')
@Check('chk_categories_base_points', '"base_points" >= 1')
@Check('chk_categories_min_points', '"min_points" >= 1')
@Check('chk_categories_max_points', '"max_points" >= "min_points"')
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

  /** Icon name or image URL. */
  @Column({ type: 'varchar', nullable: true })
  icon!: string | null;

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
