import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation.js';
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

/**
 * Every method resolves even when sending fails (the error is logged), so a mail outage
 * never breaks the request. Call them as `void this.mail.sendVerifyEmail(...)`: do not await.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly appUrl: string;

  constructor(
    private readonly transport: MailTransport,
    config: ConfigService<Env, true>,
  ) {
    this.appUrl = config.get('APP_URL', { infer: true }).replace(/\/$/, '');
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
      paymentReceiptContent(user.language, user.fullName, receipt, url),
    );
  }

  sendPaymentFailed(
    user: MailRecipient,
    paymentId: string,
    reason: string,
  ): Promise<void> {
    const url = `${this.appUrl}/wallet?paymentId=${encodeURIComponent(paymentId)}`;
    return this.deliver(
      user.email,
      paymentFailedContent(user.language, user.fullName, reason, url),
    );
  }

  private async deliver(to: string, content: MailContent): Promise<void> {
    try {
      await this.transport.send({ to, ...content });
    } catch (error) {
      this.logger.error('Failed to send email', error); // no address in the log (personal data)
    }
  }
}
