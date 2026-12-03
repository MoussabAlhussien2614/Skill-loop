import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { BookingsJobsService } from './bookings-jobs.service.js';

/**
 * The three booking jobs (SRS 9.9), every 5 minutes. Thin wrappers: the work
 * and its safety (status re-check, SKIP LOCKED) are in BookingsJobsService.
 * A failed run is logged and never crashes the scheduler; the next run retries.
 */
@Injectable()
export class BookingsJobs {
  private readonly logger = new Logger(BookingsJobs.name);

  constructor(private readonly jobs: BookingsJobsService) {}

  @Cron(CronExpression.EVERY_5_MINUTES, { name: 'expire-pending-bookings' })
  expirePending(): Promise<void> {
    return this.run('Expired', 'pending booking(s)', () =>
      this.jobs.expireDue(),
    );
  }

  @Cron(CronExpression.EVERY_5_MINUTES, { name: 'auto-complete-bookings' })
  autoComplete(): Promise<void> {
    return this.run('Auto-completed', 'booking(s)', () =>
      this.jobs.autoCompleteDue(),
    );
  }

  @Cron(CronExpression.EVERY_5_MINUTES, { name: 'session-reminders' })
  reminders(): Promise<void> {
    return this.run('Sent reminders for', 'session(s)', () =>
      this.jobs.sendReminders(),
    );
  }

  private async run(
    verb: string,
    noun: string,
    work: () => Promise<number>,
  ): Promise<void> {
    try {
      const count = await work();
      if (count > 0) this.logger.log(`${verb} ${count} ${noun}`);
    } catch (error) {
      this.logger.error(
        `${verb} ${noun} failed`,
        error instanceof Error ? error.stack : error,
      );
    }
  }
}
