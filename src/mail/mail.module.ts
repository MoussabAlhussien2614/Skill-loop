import { Module } from '@nestjs/common';
import { LogMailService, MailService } from './mail.service.js';

@Module({
  providers: [{ provide: MailService, useClass: LogMailService }],
  exports: [MailService],
})
export class MailModule {}
