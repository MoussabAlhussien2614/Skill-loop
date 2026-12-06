import { Module } from '@nestjs/common';
import { ConditionalModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module.js';
import { AUTH_GUARD_PROVIDERS } from './auth/guards/index.js';
import { BookingsModule } from './bookings/bookings.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { CoreModule } from './core/core.module.js';
import { HealthController } from './health/health.controller.js';
import { DisputesModule } from './disputes/disputes.module.js';
import { ReviewsModule } from './reviews/reviews.module.js';
import { MatchingModule } from './matching/matching.module.js';
import { MailModule } from './mail/mail.module.js';
import {
  FakeCheckoutModule,
  isFakeCheckoutEnabled,
} from './payments/fake-checkout/fake-checkout.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { PricingModule } from './pricing/pricing.module.js';
import { ServicesModule } from './services/services.module.js';
import { StorageModule } from './storage/storage.module.js';
import { VerificationModule } from './verification/verification.module.js';
import { AdminDashboardModule } from './admin-dashboard/admin-dashboard.module.js';
import { AdminSuggestionsModule } from './admin-suggestions/admin-suggestions.module.js';
import { AdminUsersModule } from './admin-users/admin-users.module.js';
import { WalletModule } from './wallet/wallet.module.js';
import { ProfileModule } from './profile/profile.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';

/**
 * The feature modules, without the infrastructure (CoreModule). The seed-demo-server
 * script imports the same list with CoreWithoutSchedulerModule.
 */
export const FEATURE_MODULES = [
  AuthModule,
  MailModule,
  StorageModule,
  CategoriesModule,
  PricingModule,
  ServicesModule,
  BookingsModule,
  DisputesModule,
  ReviewsModule,
  MatchingModule,
  WalletModule,
  VerificationModule,
  AdminUsersModule,
  AdminSuggestionsModule,
  AdminDashboardModule,
  PaymentsModule,
  ProfileModule,
  NotificationsModule,
];

@Module({
  imports: [
    CoreModule,
    ...FEATURE_MODULES,
    // The simulated checkout page: registered only when PAYMENT_MODE=simulated.
    ConditionalModule.registerWhen(FakeCheckoutModule, isFakeCheckoutEnabled),
  ],
  controllers: [HealthController],
  providers: AUTH_GUARD_PROVIDERS,
})
export class AppModule {}
