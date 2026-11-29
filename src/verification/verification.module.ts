import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MailModule } from '../mail/mail.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { VerificationRequest } from './verification-request.entity.js';
import { VerificationService } from './verification.service.js';

/**
 * Verified badge (SRS 5.8). Controllers for GET/POST /me/verification and the
 * /admin endpoints are added once auth (current user, verified member and
 * admin guards) is merged; VerificationService already holds every rule.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([VerificationRequest]),
    WalletModule,
    SettingsModule,
    MailModule,
  ],
  providers: [VerificationService],
  exports: [VerificationService],
})
export class VerificationModule {}
