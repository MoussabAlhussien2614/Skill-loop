import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation.js';
import { ConsoleMailTransport } from './console-mail.transport.js';
import { MailService } from './mail.service.js';
import { MailTransport } from './mail.transport.js';
import { SmtpMailTransport } from './smtp-mail.transport.js';
import { UnconfiguredMailTransport } from './unconfigured-mail.transport.js';

@Module({
  providers: [
    {
      provide: MailTransport,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): MailTransport => {
        const host = config.get('MAIL_HOST', { infer: true });
        if (!host) {
          if (config.get('NODE_ENV', { infer: true }) !== 'production') {
            return new ConsoleMailTransport();
          }
          new Logger(MailModule.name).warn('SMTP is not configured. Outgoing mail is disabled.');
          return new UnconfiguredMailTransport();
        }
        return new SmtpMailTransport({
          host,
          port: config.get('MAIL_PORT', { infer: true }),
          user: config.get('MAIL_USER', { infer: true }),
          password: config.get('MAIL_PASSWORD', { infer: true }),
          from: config.get('MAIL_FROM', { infer: true }),
        });
      },
    },
    MailService,
  ],
  exports: [MailService],
})
export class MailModule {}
