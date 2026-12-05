import {
  Check,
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
import {
  NOTIFICATION_TYPES,
  type NotificationData,
  type NotificationType,
} from './notification-types.js';

@Entity('notifications')
@Check(
  'ck_notifications_type',
  `"type" IN (${NOTIFICATION_TYPES.map((type) => `'${type}'`).join(', ')})`,
)
@Index('idx_notifications_user_created', { synchronize: false })
@Index('idx_notifications_user_unread', { synchronize: false })
export class Notification {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'pk_notifications',
  })
  id!: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'fk_notifications_user',
  })
  user?: Relation<User>;

  @Column({ type: 'varchar', length: 40 })
  type!: NotificationType;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  data!: NotificationData;

  @Column({ name: 'read_at', type: 'timestamptz', nullable: true })
  readAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
