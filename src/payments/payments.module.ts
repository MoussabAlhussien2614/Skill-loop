import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Env } from '../config/env.validation.js';
import { MailModule } from '../mail/mail.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { FakePaymentGateway } from './gateway/fake-payment-gateway.js';
import { PaymentGateway } from './gateway/payment-gateway.js';
import { UnconfiguredPaymentGateway } from './gateway/unconfigured-payment-gateway.js';
import { Payment } from './payment.entity.js';
import { PaymentWebhookController } from './payment-webhook.controller.js';
import { PaymentsExpiryJob } from './payments-expiry.job.js';
import { PaymentsService } from './payments.service.js';
import { PointPackage } from './point-package.entity.js';
import { PointPackagesController } from './point-packages.controller.js';
import { PointPackagesService } from './point-packages.service.js';

/**
 * The gateway used for checkout and webhooks. The real company plugs in here
 * once chosen; until then only the development fake, or nothing (fail closed).
 */
function paymentGatewayFactory(
  config: ConfigService<Env, true>,
): PaymentGateway {
  const fakeEnabled =
    config.get('PAYMENT_FAKE_GATEWAY', { infer: true }) &&
    config.get('NODE_ENV', { infer: true }) !== 'production';
  const secret = config.get('PAYMENT_WEBHOOK_SECRET', { infer: true });
  if (fakeEnabled && secret) {
    return new FakePaymentGateway(
      secret,
      config.get('API_URL', { infer: true }),
    );
  }
  return new UnconfiguredPaymentGateway();
}

/**
 * Buying points (SRS 12.7). Public now: GET /point-packages and
 * POST /payments/webhook. POST/GET /payments and the /admin endpoints are
 * added once auth is merged; PaymentsService and PointPackagesService already
 * hold every rule.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([Payment, PointPackage]),
    WalletModule,
    SettingsModule,
    MailModule,
  ],
  controllers: [PointPackagesController, PaymentWebhookController],
  providers: [
    PaymentsService,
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
