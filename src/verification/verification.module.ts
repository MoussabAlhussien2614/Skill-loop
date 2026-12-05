import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminActionsModule } from '../admin-actions/admin-actions.module.js';
import { RateLimiter } from '../common/rate-limiter.js';
import { MailModule } from '../mail/mail.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { AdminVerificationController } from './admin-verification.controller.js';
import { MyVerificationController } from './my-verification.controller.js';
import { VerificationRequest } from './verification-request.entity.js';
import { VerificationService } from './verification.service.js';

/**
 * Verified badge (SRS 5.8, ADM-12): the member's GET/POST /me/verification and
 * the admin queue. Removing a badge is POST /admin/users/{id}/remove-badge, in
 * AdminUsersModule (its answer is the admin member view). RateLimiter is the
 * partner's in-memory limiter (NFR-03), used as it is.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([VerificationRequest]),
    WalletModule,
    SettingsModule,
    MailModule,
    NotificationsModule,
    AdminActionsModule,
  ],
  controllers: [MyVerificationController, AdminVerificationController],
  providers: [VerificationService, RateLimiter],
  exports: [VerificationService],
})
export class VerificationModule {}
