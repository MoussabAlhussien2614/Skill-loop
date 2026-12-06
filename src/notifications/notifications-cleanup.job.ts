import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { SettingsService } from '../settings/settings.service.js';

@Injectable()
export class NotificationsCleanupJob {
  private readonly logger = new Logger(NotificationsCleanupJob.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: SettingsService,
  ) {}

  @Cron('0 30 3 * * *', {
    name: 'purge-old-notifications',
    waitForCompletion: true,
  })
  async purgeOldNotifications(): Promise<void> {
    await this.run();
  }

  async run(now: Date = new Date()): Promise<void> {
    try {
      const [retention, maxPerUser] = await Promise.all([
        this.settings.getNumber('notifications.retention_days'),
        this.settings.getNumber('notifications.max_per_user'),
      ]);
      await this.dataSource.query(
        `
        DELETE FROM "notifications"
        WHERE "read_at" IS NOT NULL AND "created_at" < $1::timestamptz - ($2::integer * interval '1 day')
      `,
        [now, retention],
      );
      await this.dataSource.query(
        `
        DELETE FROM "notifications" AS n USING (
          SELECT "id", row_number() OVER (PARTITION BY "user_id" ORDER BY "created_at" DESC, "id" DESC) AS position
          FROM "notifications"
        ) AS ranked
        WHERE n."id" = ranked."id" AND ranked.position > $1
      `,
        [maxPerUser],
      );
    } catch (error) {
      this.logger.error(
        'Notification cleanup failed',
        error instanceof Error ? error.stack : error,
      );
    }
  }
}
