import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PaymentsService } from './payments.service.js';

/**
 * Expire pending payments (SRS 12.7.7). The update is a single idempotent
 * statement, so it is safe when several app instances run it at once.
 */
@Injectable()
export class PaymentsExpiryJob {
  private readonly logger = new Logger(PaymentsExpiryJob.name);

  constructor(private readonly payments: PaymentsService) {}

  @Cron(CronExpression.EVERY_5_MINUTES, { name: 'expire-pending-payments' })
  async run(): Promise<void> {
    try {
      const expired = await this.payments.expirePending();
      if (expired > 0) this.logger.log(`Expired ${expired} pending payment(s)`);
    } catch (error) {
      // A failed run must not crash the scheduler; the next run tries again.
      this.logger.error(
        'Expiring pending payments failed',
        error instanceof Error ? error.stack : error,
      );
    }
  }
}
