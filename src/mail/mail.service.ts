import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation.js';
import {
  type Language,
  type MailContent,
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

  private async deliver(to: string, content: MailContent): Promise<void> {
    try {
      await this.transport.send({ to, ...content });
    } catch (error) {
      this.logger.error('Failed to send email', error); // no address in the log (personal data)
    }
  }
}
