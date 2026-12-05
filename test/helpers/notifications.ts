import type { DataSource } from 'typeorm';
import { Notification } from '../../src/notifications/notification.entity.js';
import type { NotificationType } from '../../src/notifications/notification-types.js';

export async function notificationRecipients(
  database: DataSource,
  type: NotificationType,
  data: Record<string, unknown>,
): Promise<string[]> {
  const rows = await database
    .getRepository(Notification)
    .createQueryBuilder('notice')
    .innerJoin('notice.user', 'recipient')
    .select('recipient.email', 'email')
    .where('notice.type = :type', { type })
    .andWhere('notice.data @> :data::jsonb', { data: JSON.stringify(data) })
    .getRawMany<{ email: string }>();
  return rows.map((row) => row.email).sort((a, b) => a.localeCompare(b));
}
