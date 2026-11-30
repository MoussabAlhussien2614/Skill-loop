import { ConfigModule } from '@nestjs/config';
import {
  type MailMessage,
  MailTransport,
} from '../../src/mail/mail.transport.js';

/** Keeps sent emails in memory, so tests can read them (the real MailService and templates run). */
export class MemoryMailTransport extends MailTransport {
  readonly sent: MailMessage[] = [];

  send(message: MailMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }

  to(email: string): MailMessage[] {
    return this.sent.filter((m) => m.to === email);
  }

  clear(): void {
    this.sent.length = 0;
  }
}

export const TEST_APP_URL = 'https://app.test';

/** Just the config MailService reads, for tests that don't load the whole app config. */
export function mailConfigModule() {
  return ConfigModule.forRoot({
    isGlobal: true,
    ignoreEnvFile: true,
    load: [() => ({ APP_URL: TEST_APP_URL })],
  });
}
