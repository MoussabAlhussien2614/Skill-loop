import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { z } from 'zod';
import { AppException } from '../common/app.exception.js';
import { pageOf, skipTake } from '../common/pagination.js';
import type { Language } from '../mail/mail-templates.js';
import { renderNotification } from './notification-templates.js';
import type { NotificationInput } from './notification-types.js';
import { Notification } from './notification.entity.js';
import type { ListNotificationsQuery } from './notifications.schemas.js';

const uuid = z.uuid();
const notFound = () =>
  new AppException(404, 'NOT_FOUND', 'Notification not found');

function response(row: Notification, language: Language) {
  return {
    id: row.id,
    type: row.type,
    ...renderNotification(row.type, row.data, language),
    data: row.data,
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly dataSource: DataSource) {}

  async notify(
    manager: EntityManager | null,
    input: NotificationInput,
  ): Promise<void> {
    const ids =
      'userId' in input ? [input.userId] : [...new Set(input.userIds)];
    if (ids.length === 0) return;
    const insert = (writer: EntityManager) =>
      writer.insert(
        Notification,
        ids.map((userId) => ({ userId, type: input.type, data: input.data })),
      );
    try {
      if (manager) {
        await manager.transaction(insert);
      } else {
        await insert(this.dataSource.manager);
      }
    } catch (error) {
      this.logger.error(
        `Could not create ${input.type} notification`,
        error instanceof Error ? error.stack : error,
      );
    }
  }

  async list(
    userId: string,
    query: ListNotificationsQuery,
    language: Language,
  ) {
    const repo = this.dataSource.getRepository(Notification);
    const where =
      query.status === 'unread' ? { userId, readAt: IsNull() } : { userId };
    const [[rows, total], unreadCount] = await Promise.all([
      repo.findAndCount({
        where,
        order: { createdAt: 'DESC', id: 'DESC' },
        ...skipTake(query),
      }),
      this.countUnread(userId),
    ]);
    return {
      ...pageOf(
        rows.map((row) => response(row, language)),
        total,
        query,
      ),
      unreadCount,
    };
  }

  countUnread(userId: string): Promise<number> {
    return this.dataSource
      .getRepository(Notification)
      .countBy({ userId, readAt: IsNull() });
  }

  async read(userId: string, id: string, language: Language) {
    if (!uuid.safeParse(id).success) throw notFound();
    const repo = this.dataSource.getRepository(Notification);
    await repo.update(
      { id, userId, readAt: IsNull() },
      { readAt: () => 'now()' },
    );
    const row = await repo.findOneBy({ id });
    if (!row) throw notFound();
    if (row.userId !== userId)
      throw new AppException(
        403,
        'FORBIDDEN',
        'This notification belongs to another member',
      );
    return response(row, language);
  }

  async readAll(userId: string): Promise<number> {
    const result = await this.dataSource
      .getRepository(Notification)
      .update({ userId, readAt: IsNull() }, { readAt: () => 'now()' });
    return result.affected ?? 0;
  }
}
