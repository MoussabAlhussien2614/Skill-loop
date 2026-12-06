import { MailTransport } from './mail.transport.js';

/** Allows demo deployments without SMTP to run without exposing email contents. */
export class UnconfiguredMailTransport extends MailTransport {
  send(): Promise<void> {
    return Promise.reject(new Error('SMTP is not configured'));
  }
}
