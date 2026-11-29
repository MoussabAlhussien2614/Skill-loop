import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { User } from '../users/user.entity.js';

export const GIFT_GRANT_TYPES = ['WELCOME', 'FIRST_SERVICE'] as const;
export type GiftGrantType = (typeof GIFT_GRANT_TYPES)[number];

/**
 * One gift of each type per phone number, forever (SRS 3.5, 3.8). Changing
 * the phone or registering again with an old phone gives nothing new.
 */
@Entity('gift_grants')
@Check('chk_gift_grants_type', `"type" IN ('WELCOME', 'FIRST_SERVICE')`)
@Unique('uq_gift_grants_type_phone', ['type', 'phone'])
export class GiftGrant {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 20 })
  type!: GiftGrantType;

  /** The phone at the time of the gift (E.164). */
  @Column({ type: 'varchar', length: 20 })
  phone!: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User)
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'fk_gift_grants_user',
  })
  user?: Relation<User>;

  /** The amount given at the time (150 / 80). */
  @Column({ type: 'int' })
  points!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
