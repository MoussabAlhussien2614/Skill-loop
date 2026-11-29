import type { Logger } from '@nestjs/common';
import type { MailMessage, MailService } from './mail.service.js';

/**
 * Sends an email after the work is saved. A failing email server must never
 * turn a committed change (points added, badge approved) into an error for
 * the caller, so failures are logged and swallowed here.
 */
export async function sendSafely(
  mail: MailService,
  message: MailMessage,
  logger: Logger,
): Promise<void> {
  try {
    await mail.send(message);
  } catch (error) {
    logger.error(
      `Email ${message.template} failed`,
      error instanceof Error ? error.stack : error,
    );
  }
}
