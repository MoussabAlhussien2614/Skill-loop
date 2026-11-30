import {
  Check, Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique,
} from 'typeorm';
import { User } from '../users/user.entity.js';

export type GiftType = 'WELCOME' | 'FIRST_SERVICE';

/** One gift of each type per phone number, forever (SRS 3.5 and 3.8). */
@Entity('gift_grants')
@Check('chk_gift_grants_type', `"type" IN ('WELCOME','FIRST_SERVICE')`)
@Unique('uq_gift_grants_type_phone', ['type', 'phone'])
export class GiftGrant {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 20 })
  type!: GiftType;

  @Column({ type: 'varchar', length: 20 })
  phone!: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'fk_gift_grants_user' })
  user?: User;

  /** The amount at the time (150 or 80), so later setting changes don't rewrite history. */
  @Column({ type: 'int' })
  points!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}