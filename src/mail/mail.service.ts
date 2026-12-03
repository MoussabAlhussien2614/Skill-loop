import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation.js';
import {
  disputeOpenedContent,
  disputeQueuedContent,
  disputeResolvedContent,
  type DisputeReasonCode,
} from './dispute-mail-templates.js';
import {
  suggestionDecidedContent,
  type SuggestionDecision,
} from './category-mail-templates.js';
import { MailDates } from './mail-dates.js';
import {
  bookingAcceptedContent,
  bookingCancelledBySuspensionContent,
  bookingCancelledContent,
  bookingChangesRequestedContent,
  bookingCompletedContent,
  bookingDeclinedContent,
  bookingDeliveredContent,
  bookingRequestedContent,
  type BookingMailInfo,
  sessionReminderContent,
} from './booking-mail-templates.js';
import {
  badgeApprovedContent,
  badgeRejectedContent,
  badgeRemovedContent,
  firstServicePointsContent,
  type Language,
  type MailContent,
  paymentFailedContent,
  paymentReceiptContent,
  type ReceiptDetails,
  resetPasswordContent,
  verifyEmailContent,
} from './mail-templates.js';
import { MailTransport } from './mail.transport.js';

export interface MailRecipient {
  email: string;
  fullName: string;
  language: Language;
}

/** A booking as the booking emails need it (SRS 13.2). */
export interface BookingMail extends BookingMailInfo {
  id: string;
}

/**
 * Every method resolves even when sending fails (the error is logged), so a mail outage
 * never breaks the request. Call them as `void this.mail.sendVerifyEmail(...)`: do not await.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly appUrl: string;
  /** Email dates in MAIL_TIME_ZONE (the API itself stays in UTC). */
  private readonly dates: MailDates;

  constructor(
    private readonly transport: MailTransport,
    config: ConfigService<Env, true>,
  ) {
    this.appUrl = config.get('APP_URL', { infer: true }).replace(/\/$/, '');
    this.dates = new MailDates(
      config.get('MAIL_TIME_ZONE', { infer: true }) ?? 'UTC',
    );
  }

  sendVerifyEmail(user: MailRecipient, token: string): Promise<void> {
    const url = `${this.appUrl}/verify-email?token=${encodeURIComponent(token)}`;
    return this.deliver(
      user.email,
      verifyEmailContent(user.language, user.fullName, url),
    );
  }

  sendPasswordReset(user: MailRecipient, token: string): Promise<void> {
    const url = `${this.appUrl}/reset-password?token=${encodeURIComponent(token)}`;
    return this.deliver(
      user.email,
      resetPasswordContent(user.language, user.fullName, url),
    );
  }

  /** Gift points for the first published service (SRS 3.8). */
  sendFirstServicePoints(user: MailRecipient, points: number): Promise<void> {
    return this.deliver(
      user.email,
      firstServicePointsContent(
        user.language,
        user.fullName,
        points,
        `${this.appUrl}/wallet`,
      ),
    );
  }

  /** Category suggestion approved or merged; their services moved (SRS 13.2, CAT-05). */
  sendSuggestionDecided(
    user: MailRecipient,
    info: SuggestionDecision,
  ): Promise<void> {
    return this.deliver(
      user.email,
      suggestionDecidedContent(
        user.language,
        user.fullName,
        info,
        info.moved === 'PROFILE'
          ? `${this.appUrl}/me`
          : `${this.appUrl}/me/services`,
      ),
    );
  }

  /** Verified badge approved; bonusPoints is 0 after the first approval (VER-05, VER-09). */
  sendBadgeApproved(user: MailRecipient, bonusPoints: number): Promise<void> {
    return this.deliver(
      user.email,
      badgeApprovedContent(
        user.language,
        user.fullName,
        bonusPoints,
        `${this.appUrl}/me`,
      ),
    );
  }

  sendBadgeRejected(
    user: MailRecipient,
    reason: string,
    canRequestAt: Date,
  ): Promise<void> {
    return this.deliver(
      user.email,
      badgeRejectedContent(
        user.language,
        user.fullName,
        reason,
        canRequestAt,
        `${this.appUrl}/verification`,
        this.dates,
      ),
    );
  }

  sendBadgeRemoved(
    user: MailRecipient,
    reason: string,
    canRequestAt: Date,
  ): Promise<void> {
    return this.deliver(
      user.email,
      badgeRemovedContent(
        user.language,
        user.fullName,
        reason,
        canRequestAt,
        `${this.appUrl}/verification`,
        this.dates,
      ),
    );
  }

  /** Receipt after a verified payment (PAY-13). */
  sendPaymentReceipt(
    user: MailRecipient,
    paymentId: string,
    receipt: ReceiptDetails,
  ): Promise<void> {
    const url = `${this.appUrl}/wallet?paymentId=${encodeURIComponent(paymentId)}`;
    return this.deliver(
      user.email,
      paymentReceiptContent(
        user.language,
        user.fullName,
        receipt,
        url,
        this.dates,
      ),
    );
  }

  sendPaymentFailed(
    user: MailRecipient,
    paymentId: string,
    reason: string,
    simulated = false,
  ): Promise<void> {
    const url = `${this.appUrl}/wallet?paymentId=${encodeURIComponent(paymentId)}`;
    return this.deliver(
      user.email,
      paymentFailedContent(
        user.language,
        user.fullName,
        reason,
        url,
        simulated,
      ),
    );
  }

  // --- Bookings (SRS 13.2). Every email links to the booking page (NOTIF-02).

  sendBookingRequested(
    provider: MailRecipient,
    booking: BookingMail,
    receiverName: string,
    answerWithinHours: number,
  ): Promise<void> {
    return this.deliver(
      provider.email,
      bookingRequestedContent(
        provider.language,
        provider.fullName,
        booking,
        receiverName,
        answerWithinHours,
        this.bookingUrl(booking),
      ),
    );
  }

  sendBookingAccepted(
    receiver: MailRecipient,
    booking: BookingMail,
    providerName: string,
    dueAt: Date | null,
  ): Promise<void> {
    return this.deliver(
      receiver.email,
      bookingAcceptedContent(
        receiver.language,
        receiver.fullName,
        booking,
        providerName,
        dueAt,
        this.bookingUrl(booking),
        this.dates,
      ),
    );
  }

  sendBookingDeclined(
    receiver: MailRecipient,
    booking: BookingMail,
    providerName: string,
    reason: string | null,
  ): Promise<void> {
    return this.deliver(
      receiver.email,
      bookingDeclinedContent(
        receiver.language,
        receiver.fullName,
        booking,
        providerName,
        reason,
        this.bookingUrl(booking),
      ),
    );
  }

  /** `by` is the other side's name, or null for the automatic cancel. */
  sendBookingCancelled(
    to: MailRecipient,
    booking: BookingMail,
    by: string | null,
    refunded: boolean,
    reason: string | null,
  ): Promise<void> {
    return this.deliver(
      to.email,
      bookingCancelledContent(
        to.language,
        to.fullName,
        booking,
        by,
        refunded,
        reason,
        this.bookingUrl(booking),
      ),
    );
  }

  /** A PENDING booking cancelled because the other member was suspended (SRS 9.5). */
  sendBookingCancelledBySuspension(
    to: MailRecipient,
    booking: BookingMail,
    refunded: boolean,
  ): Promise<void> {
    return this.deliver(
      to.email,
      bookingCancelledBySuspensionContent(
        to.language,
        to.fullName,
        booking,
        refunded,
        this.bookingUrl(booking),
      ),
    );
  }

  sendSessionReminder(
    to: MailRecipient,
    booking: BookingMail,
    otherName: string,
    scheduledAt: Date,
  ): Promise<void> {
    return this.deliver(
      to.email,
      sessionReminderContent(
        to.language,
        to.fullName,
        booking,
        otherName,
        scheduledAt,
        this.bookingUrl(booking),
        this.dates,
      ),
    );
  }

  sendBookingDelivered(
    receiver: MailRecipient,
    booking: BookingMail,
    providerName: string,
    autoCompleteAt: Date,
  ): Promise<void> {
    return this.deliver(
      receiver.email,
      bookingDeliveredContent(
        receiver.language,
        receiver.fullName,
        booking,
        providerName,
        autoCompleteAt,
        this.bookingUrl(booking),
        this.dates,
      ),
    );
  }

  sendBookingChangesRequested(
    provider: MailRecipient,
    booking: BookingMail,
    receiverName: string,
    note: string,
    dueAt: Date,
  ): Promise<void> {
    return this.deliver(
      provider.email,
      bookingChangesRequestedContent(
        provider.language,
        provider.fullName,
        booking,
        receiverName,
        note,
        dueAt,
        this.bookingUrl(booking),
        this.dates,
      ),
    );
  }

  sendBookingCompleted(
    to: MailRecipient,
    booking: BookingMail,
    role: 'RECEIVER' | 'PROVIDER',
  ): Promise<void> {
    return this.deliver(
      to.email,
      bookingCompletedContent(
        to.language,
        to.fullName,
        booking,
        role,
        this.bookingUrl(booking),
      ),
    );
  }

  // --- Disputes (SRS 13.2, DISP-04, DISP-08)

  /** To the provider: open the booking page to respond. */
  sendDisputeOpened(
    provider: MailRecipient,
    booking: BookingMail,
    receiverName: string,
    reason: DisputeReasonCode,
  ): Promise<void> {
    return this.deliver(
      provider.email,
      disputeOpenedContent(
        provider.language,
        provider.fullName,
        booking,
        receiverName,
        reason,
        this.bookingUrl(booking),
      ),
    );
  }

  /** To an admin: open the dispute in the admin panel. */
  sendDisputeQueued(
    admin: MailRecipient,
    disputeId: string,
    booking: BookingMail,
    names: { receiver: string; provider: string },
    reason: DisputeReasonCode,
  ): Promise<void> {
    return this.deliver(
      admin.email,
      disputeQueuedContent(
        admin.language,
        admin.fullName,
        booking,
        names.receiver,
        names.provider,
        reason,
        `${this.appUrl}/admin/disputes/${encodeURIComponent(disputeId)}`,
      ),
    );
  }

  /** To each side: `points` is what this reader gets (refund or earning). */
  sendDisputeResolved(
    to: MailRecipient,
    booking: BookingMail,
    role: 'RECEIVER' | 'PROVIDER',
    points: number,
    adminNote: string,
  ): Promise<void> {
    return this.deliver(
      to.email,
      disputeResolvedContent(
        to.language,
        to.fullName,
        booking,
        role,
        points,
        adminNote,
        this.bookingUrl(booking),
      ),
    );
  }

  private bookingUrl(booking: BookingMail): string {
    return `${this.appUrl}/bookings/${encodeURIComponent(booking.id)}`;
  }

  private async deliver(to: string, content: MailContent): Promise<void> {
    try {
      await this.transport.send({ to, ...content });
    } catch (error) {
      this.logger.error('Failed to send email', error); // no address in the log (personal data)
    }
  }
}
