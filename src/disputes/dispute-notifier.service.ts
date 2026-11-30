import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { BookingsService } from '../bookings/bookings.service.js';
import type { BookingMail } from '../mail/mail.service.js';
import { MailService } from '../mail/mail.service.js';
import { User } from '../users/user.entity.js';
import { Dispute } from './dispute.entity.js';

/**
 * The dispute emails (SRS 13.2), sent after commit. Reads the saved rows
 * fresh. Never throws: a failure is logged and the request carries on.
 */
@Injectable()
export class DisputeNotifier {
  private readonly logger = new Logger(DisputeNotifier.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly bookings: BookingsService,
    private readonly mail: MailService,
  ) {}

  /** "Dispute opened": the provider (DISP-04) and every active admin (ADM-04). */
  async opened(disputeId: string): Promise<void> {
    await this.safely('opened', async () => {
      const loaded = await this.load(disputeId);
      if (!loaded) return;
      const { dispute, booking, info } = loaded;
      const admins = await this.dataSource.getRepository(User).find({
        where: { role: 'ADMIN', status: 'ACTIVE' },
      });
      await Promise.all([
        this.mail.sendDisputeOpened(
          booking.provider,
          info,
          booking.receiver.fullName,
          dispute.reason,
        ),
        ...admins.map((admin) =>
          this.mail.sendDisputeQueued(
            admin,
            dispute.id,
            info,
            {
              receiver: booking.receiver.fullName,
              provider: booking.provider.fullName,
            },
            dispute.reason,
          ),
        ),
      ]);
    });
  }

  /** "Dispute resolved" (DISP-08): each side with the points they get and the admin's note. */
  async resolved(disputeId: string): Promise<void> {
    await this.safely('resolved', async () => {
      const loaded = await this.load(disputeId);
      if (!loaded) return;
      const { dispute, booking, info } = loaded;
      const refund = Math.round(
        (booking.pricePoints * (dispute.receiverPercent ?? 0)) / 100,
      );
      const note = dispute.adminNote ?? '';
      await Promise.all([
        this.mail.sendDisputeResolved(
          booking.receiver,
          info,
          'RECEIVER',
          refund,
          note,
        ),
        this.mail.sendDisputeResolved(
          booking.provider,
          info,
          'PROVIDER',
          booking.pricePoints - refund,
          note,
        ),
      ]);
    });
  }

  private async load(disputeId: string) {
    const dispute = await this.dataSource
      .getRepository(Dispute)
      .findOneBy({ id: disputeId });
    if (!dispute) return null;
    const booking = await this.bookings.findWithSides(dispute.bookingId);
    if (!booking) return null;
    const info: BookingMail = {
      id: booking.id,
      serviceTitle: booking.serviceTitle,
      pricePoints: booking.pricePoints,
    };
    return { dispute, booking, info };
  }

  private async safely(what: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.error(
        `Dispute ${what} email failed`,
        error instanceof Error ? error.stack : error,
      );
    }
  }
}
