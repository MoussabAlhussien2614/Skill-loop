import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments.module.js';
import { FakeCheckoutController } from './fake-checkout.controller.js';

/** DEVELOPMENT ONLY. AppModule imports it only when the fake gateway is enabled. */
@Module({
  imports: [PaymentsModule],
  controllers: [FakeCheckoutController],
})
export class FakeCheckoutModule {}

/**
 * The same rule as the env validation and the gateway factory: on only with
 * PAYMENT_FAKE_GATEWAY=true, never in production. Reads the raw environment
 * because ConditionalModule runs before config values are parsed.
 */
export function isFakeCheckoutEnabled(env: NodeJS.ProcessEnv): boolean {
  return env.PAYMENT_FAKE_GATEWAY === 'true' && env.NODE_ENV !== 'production';
}
