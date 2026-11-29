import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

const decimalToNumber = {
  to: (value: number) => value,
  from: (value: string | null) => (value === null ? null : Number(value)),
};

@Entity('users')
@Check('chk_users_points', '"points_available" >= 0 AND "points_held" >= 0')
@Check('chk_users_language', `"language" IN ('ar', 'en')`)
@Check('chk_users_role', `"role" IN ('USER', 'ADMIN')`)
@Check('chk_users_status', `"status" IN ('ACTIVE', 'SUSPENDED')`)
export class User {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'full_name', type: 'varchar', length: 100 })
  fullName!: string;

  /** Stored lowercase: lowercase it before every lookup and insert. */
  @Column({ type: 'varchar', length: 255, unique: true })
  email!: string;

  /** E.164. Null only for a Google user who has not added a phone yet. */
  @Column({ type: 'varchar', length: 20, unique: true, nullable: true })
  phone!: string | null;

  /** Null for Google-only accounts. Not selected by default: ask for it with addSelect. */
  @Column({
    name: 'password_hash',
    type: 'varchar',
    length: 255,
    nullable: true,
    select: false,
  })
  passwordHash!: string | null;

  @Column({
    name: 'google_id',
    type: 'varchar',
    length: 255,
    unique: true,
    nullable: true,
  })
  googleId!: string | null;

  @Column({ name: 'photo_url', type: 'varchar', length: 500, nullable: true })
  photoUrl!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  bio!: string | null;

  @Column({ type: 'varchar', length: 60, nullable: true })
  city!: string | null;

  @Column({ type: 'varchar', length: 2, default: 'ar' })
  language!: 'ar' | 'en';

  @Column({ type: 'varchar', length: 10, default: 'USER' })
  role!: 'USER' | 'ADMIN';

  @Column({ type: 'varchar', length: 10, default: 'ACTIVE' })
  status!: 'ACTIVE' | 'SUSPENDED';

  @Column({
    name: 'suspended_reason',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  suspendedReason!: string | null;

  @Column({ name: 'suspended_at', type: 'timestamptz', nullable: true })
  suspendedAt!: Date | null;

  @Column({ name: 'email_verified_at', type: 'timestamptz', nullable: true })
  emailVerifiedAt!: Date | null;

  /** Set once the welcome points were given: once per account (SRS 3.5). */
  @Column({ name: 'welcome_granted_at', type: 'timestamptz', nullable: true })
  welcomeGrantedAt!: Date | null;

  /** Set once the first-service bonus was given: once per account (SRS 3.8). */
  @Column({
    name: 'first_service_bonus_at',
    type: 'timestamptz',
    nullable: true,
  })
  firstServiceBonusAt!: Date | null;

  /** The verified badge (SRS 5.8). Null = no badge. */
  @Column({ name: 'verified_badge_at', type: 'timestamptz', nullable: true })
  verifiedBadgeAt!: Date | null;

  /** Set once the verified badge bonus was given: never again, even after removal (SRS 3.8). */
  @Column({
    name: 'badge_bonus_granted_at',
    type: 'timestamptz',
    nullable: true,
  })
  badgeBonusGrantedAt!: Date | null;

  @Column({ name: 'points_available', type: 'int', default: 0 })
  pointsAvailable!: number;

  @Column({ name: 'points_held', type: 'int', default: 0 })
  pointsHeld!: number;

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

  @Column({ name: 'completed_bookings_count', type: 'int', default: 0 })
  completedBookingsCount!: number;

  @Column({ name: 'last_login_at', type: 'timestamptz', nullable: true })
  lastLoginAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
