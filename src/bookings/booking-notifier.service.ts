import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MailService, type BookingMail } from '../mail/mail.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { Booking } from './booking.entity.js';
import { BOOKING_SETTINGS } from './bookings.constants.js';
import type { BookingWithSides } from './bookings.responses.js';

/** Which booking email to send (SRS 13.2). */
export type BookingNotice =
  | 'REQUESTED'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'DELIVERED'
  | 'CHANGES_REQUESTED'
  | 'COMPLETED'
  | 'REMINDER';

/**
 * Sends the booking emails after the change is committed. It reads the
 * booking fresh, so the email shows what was saved. Never throws: a mail or
 * read failure is logged and the request (or job) carries on.
 */
@Injectable()
export class BookingNotifier {
  private readonly logger = new Logger(BookingNotifier.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly mail: MailService,
    private readonly settings: SettingsService,
  ) {}

  /** Call as `void notifier.send(...)`, after commit. */
  async send(bookingId: string, notice: BookingNotice): Promise<void> {
    try {
      const booking = (await this.dataSource.getRepository(Booking).findOne({
        where: { id: bookingId },
        relations: { receiver: true, provider: true },
      })) as BookingWithSides | null;
      if (!booking) return;
      await this.deliver(booking, notice);
    } catch (error) {
      this.logger.error(
        `Booking email ${notice} failed`,
        error instanceof Error ? error.stack : error,
      );
    }
  }

  /**
   * A PENDING booking cancelled because `suspendedUserId` was suspended: only
   * the other side is told (the suspended member can't log in). Call as
   * `void`, after commit. Never throws.
   */
  async sendSuspensionCancel(
    bookingId: string,
    suspendedUserId: string,
  ): Promise<void> {
    try {
      const booking = (await this.dataSource.getRepository(Booking).findOne({
        where: { id: bookingId },
        relations: { receiver: true, provider: true },
      })) as BookingWithSides | null;
      if (!booking) return;
      const receiverSuspended = booking.receiverId === suspendedUserId;
      await this.mail.sendBookingCancelledBySuspension(
        receiverSuspended ? booking.provider : booking.receiver,
        {
          id: booking.id,
          serviceTitle: booking.serviceTitle,
          pricePoints: booking.pricePoints,
        },
        !receiverSuspended, // the receiver got the points back
      );
    } catch (error) {
      this.logger.error(
        'Booking email (suspension) failed',
        error instanceof Error ? error.stack : error,
      );
    }
  }

  private async deliver(booking: BookingWithSides, notice: BookingNotice) {
    const { receiver, provider } = booking;
    const info: BookingMail = {
      id: booking.id,
      serviceTitle: booking.serviceTitle,
      pricePoints: booking.pricePoints,
    };
    switch (notice) {
      case 'REQUESTED': {
        const hours = await this.settings.getNumber(
          BOOKING_SETTINGS.pendingExpiryHours,
        );
        return this.mail.sendBookingRequested(
          provider,
          info,
          receiver.fullName,
          hours,
        );
      }
      case 'ACCEPTED':
        return this.mail.sendBookingAccepted(
          receiver,
          info,
          provider.fullName,
          booking.dueAt,
        );
      case 'DECLINED':
        return this.mail.sendBookingDeclined(
          receiver,
          info,
          provider.fullName,
          booking.declineReason,
        );
      case 'CANCELLED':
        // The side that did not cancel hears about it; the receiver also hears about the refund.
        return booking.cancelledBy === 'PROVIDER'
          ? this.mail.sendBookingCancelled(
              receiver,
              info,
              provider.fullName,
              true,
              booking.cancelReason,
            )
          : this.mail.sendBookingCancelled(
              provider,
              info,
              receiver.fullName,
              false,
              booking.cancelReason,
            );
      case 'EXPIRED':
        return this.mail.sendBookingCancelled(receiver, info, null, true, null);
      case 'DELIVERED':
        return this.mail.sendBookingDelivered(
          receiver,
          info,
          provider.fullName,
          booking.autoCompleteAt!,
        );
      case 'CHANGES_REQUESTED':
        return this.mail.sendBookingChangesRequested(
          provider,
          info,
          receiver.fullName,
          booking.lastChangeRequestNote!,
          booking.dueAt!,
        );
      case 'COMPLETED':
        await Promise.all([
          this.mail.sendBookingCompleted(receiver, info, 'RECEIVER'),
          this.mail.sendBookingCompleted(provider, info, 'PROVIDER'),
        ]);
        return;
      case 'REMINDER':
        await Promise.all([
          this.mail.sendSessionReminder(
            receiver,
            info,
            provider.fullName,
            booking.scheduledAt!,
          ),
          this.mail.sendSessionReminder(
            provider,
            info,
            receiver.fullName,
            booking.scheduledAt!,
          ),
        ]);
        return;
    }
  }
}
