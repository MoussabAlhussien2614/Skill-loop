import { Logger } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ConsoleMailTransport } from './console-mail.transport.js';
import { MailModule } from './mail.module.js';
import { MailService } from './mail.service.js';
import { MailTransport } from './mail.transport.js';
import { UnconfiguredMailTransport } from './unconfigured-mail.transport.js';

async function loadMailModule(nodeEnv: string) {
  const values: Record<string, string> = {
    NODE_ENV: nodeEnv,
    APP_URL: 'https://app.example.test',
  };
  return Test.createTestingModule({
    imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), MailModule],
  })
    .overrideProvider(ConfigService)
    .useValue({ get: (name: string) => values[name] })
    .compile();
}

describe('MailModule without SMTP', () => {
  afterEach(() => vi.restoreAllMocks());

  it('selects the safe transport and keeps email content out of production logs', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const moduleRef = await loadMailModule('production');
    try {
      expect(moduleRef.get(MailTransport)).toBeInstanceOf(UnconfiguredMailTransport);
      await moduleRef.get(MailService).sendPasswordReset({
        email: 'member@example.test',
        fullName: 'Member',
        language: 'en',
      }, 'test-only-reset-token');
      const logged = [log, warn, error].flatMap((spy) => spy.mock.calls.flat()).join(' ');
      expect(logged).not.toContain('test-only-reset-token');
      expect(logged).not.toContain('member@example.test');
      expect(error).toHaveBeenCalledWith('Failed to send email', expect.any(Error));
    } finally {
      await moduleRef.close();
    }
  });

  it('keeps the console transport available in development', async () => {
    const moduleRef = await loadMailModule('development');
    try {
      expect(moduleRef.get(MailTransport)).toBeInstanceOf(ConsoleMailTransport);
    } finally {
      await moduleRef.close();
    }
  });
});
