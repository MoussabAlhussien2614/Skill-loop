import { Injectable, Logger } from '@nestjs/common';

/** The emails added in v1.3 (SRS 13.2). The booking and auth emails join this list later. */
export type MailTemplate =
  | 'WELCOME_POINTS'
  | 'FIRST_SERVICE_POINTS'
  | 'BADGE_APPROVED'
  | 'BADGE_REJECTED'
  | 'BADGE_REMOVED'
  | 'PAYMENT_RECEIPT'
  | 'PAYMENT_FAILED';

export interface MailMessage {
  to: string;
  /** The member's interface language (NOTIF-01). */
  language: 'ar' | 'en';
  template: MailTemplate;
  /** Values the template shows, e.g. { points: 150 }. */
  data: Record<string, string | number | null>;
}

/**
 * Sends emails. Inject this class; the implementation is chosen in MailModule.
 * Callers send only after their database transaction has committed, so a
 * rolled-back change never sends an email.
 */
export abstract class MailService {
  abstract send(message: MailMessage): Promise<void>;
}

/**
 * Development implementation: logs the email instead of sending it. Replace it
 * in MailModule with a real one (e.g. @nestjs/mail behind a queue, NOTIF-03);
 * nothing else changes.
 */
@Injectable()
export class LogMailService extends MailService {
  private readonly logger = new Logger('Mail');

  send(message: MailMessage): Promise<void> {
    // No address in the log line beyond the domain: logs are not the place for personal data.
    const domain = message.to.split('@')[1] ?? '?';
    this.logger.log(
      `[${message.template}] to *@${domain} (${message.language}) ${JSON.stringify(message.data)}`,
    );
    return Promise.resolve();
  }
}
