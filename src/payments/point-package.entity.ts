import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

/** A points package for sale (SRS 12.7.2). Data the admin manages, not code. */
@Entity('point_packages')
@Unique('uq_point_packages_code', ['code'])
@Check('chk_point_packages_points', '"points" >= 1')
@Check('chk_point_packages_price_cents', '"price_cents" >= 1')
export class PointPackage {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Stable name for the frontend and reports, e.g. STARTER. */
  @Column({ type: 'varchar', length: 30 })
  code!: string;

  @Column({ name: 'name_ar', type: 'varchar', length: 40 })
  nameAr!: string;

  @Column({ name: 'name_en', type: 'varchar', length: 40 })
  nameEn!: string;

  @Column({ type: 'int' })
  points!: number;

  /** Smallest currency unit: 2000 = 20.00. Integers avoid rounding mistakes. */
  @Column({ name: 'price_cents', type: 'int' })
  priceCents!: number;

  /** ISO 4217. */
  @Column({ type: 'varchar', length: 3, default: 'USD' })
  currency!: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
