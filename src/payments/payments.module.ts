import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminActionsModule } from '../admin-actions/admin-actions.module.js';
import { RateLimiter } from '../common/rate-limiter.js';
import type { Env } from '../config/env.validation.js';
import { MailModule } from '../mail/mail.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { AdminPaymentsController } from './admin-payments.controller.js';
import { AdminPointPackagesController } from './admin-point-packages.controller.js';
import { FakePaymentGateway } from './gateway/fake-payment-gateway.js';
import { PaymentGateway } from './gateway/payment-gateway.js';
import { UnconfiguredPaymentGateway } from './gateway/unconfigured-payment-gateway.js';
import { Payment } from './payment.entity.js';
import { PaymentWebhookController } from './payment-webhook.controller.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsExpiryJob } from './payments-expiry.job.js';
import { PaymentsService } from './payments.service.js';
import { PointPackage } from './point-package.entity.js';
import { PointPackagesController } from './point-packages.controller.js';
import { PointPackagesService } from './point-packages.service.js';

/**
 * The gateway used for checkout and webhooks (PAYMENT_MODE). The real company
 * plugs in here once chosen; until then the simulation, or nothing (fail closed).
 */
function paymentGatewayFactory(
  config: ConfigService<Env, true>,
): PaymentGateway {
  const simulated = config.get('PAYMENT_MODE', { infer: true }) === 'simulated';
  const secret = config.get('PAYMENT_WEBHOOK_SECRET', { infer: true });
  if (simulated && secret) {
    new Logger('PaymentsModule').warn(
      'Payments are SIMULATED (PAYMENT_MODE=simulated): no real money is charged',
    );
    return new FakePaymentGateway(
      secret,
      config.get('API_URL', { infer: true }),
    );
  }
  return new UnconfiguredPaymentGateway();
}

/**
 * Buying points (SRS 12.7, ADM-13, ADM-14): packages (public), member
 * payments, the gateway webhook, and the admin payments and packages.
 * RateLimiter is the partner's in-memory limiter (NFR-03), used as it is.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([Payment, PointPackage]),
    WalletModule,
    SettingsModule,
    MailModule,
    NotificationsModule,
    AdminActionsModule,
  ],
  controllers: [
    PointPackagesController,
    PaymentsController,
    PaymentWebhookController,
    AdminPaymentsController,
    AdminPointPackagesController,
  ],
  providers: [
    PaymentsService,
    RateLimiter,
    PointPackagesService,
    PaymentsExpiryJob,
    {
      provide: PaymentGateway,
      inject: [ConfigService],
      useFactory: paymentGatewayFactory,
    },
  ],
  exports: [PaymentsService, PointPackagesService],
})
export class PaymentsModule {}
