import { Logger } from '@nestjs/common';
import { type MailMessage, MailTransport } from './mail.transport.js';

/** Development fallback when MAIL_HOST is not set. Never use in production: it logs links with tokens. */
export class ConsoleMailTransport extends MailTransport {
  private readonly logger = new Logger('MAIL');

  send(message: MailMessage): Promise<void> {
    this.logger.log(
      `To: ${message.to}\nSubject: ${message.subject}\n${message.text}`,
    );
    return Promise.resolve();
  }
}
