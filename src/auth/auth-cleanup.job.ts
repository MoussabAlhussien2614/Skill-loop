import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { EmailToken } from './email-token.entity.js';
import { RefreshToken } from './refresh-token.entity.js';

const KEEP_AFTER_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;

/** Deletes tokens a week after they expired. Safe to run on several instances at once. */
@Injectable()
export class AuthCleanupJob {
  private readonly logger = new Logger(AuthCleanupJob.name);

  constructor(
    @InjectRepository(RefreshToken) private readonly refreshTokens: Repository<RefreshToken>,
    @InjectRepository(EmailToken) private readonly emailTokens: Repository<EmailToken>,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_3AM, { name: 'purge-expired-auth-tokens' })
  async run(): Promise<void> {
    try {
      const cutoff = new Date(Date.now() - KEEP_AFTER_EXPIRY_MS);
      const refresh = await this.refreshTokens.delete({ expiresAt: LessThan(cutoff) });
      const email = await this.emailTokens.delete({ expiresAt: LessThan(cutoff) });
      this.logger.log(`Purged ${refresh.affected ?? 0} refresh and ${email.affected ?? 0} email tokens`);
    } catch (error) {
      this.logger.error('Purging expired tokens failed', error instanceof Error ? error.stack : error);
    }
  }
}