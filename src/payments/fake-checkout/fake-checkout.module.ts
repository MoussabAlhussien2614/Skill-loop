import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments.module.js';
import { FakeCheckoutController } from './fake-checkout.controller.js';

/** The simulated checkout page. AppModule imports it only when PAYMENT_MODE=simulated. */
@Module({
  imports: [PaymentsModule],
  controllers: [FakeCheckoutController],
})
export class FakeCheckoutModule {}

/**
 * The same rule as the gateway factory: on only with PAYMENT_MODE=simulated
 * (production included, for the demo). Reads the raw environment because
 * ConditionalModule runs before config values are parsed.
 */
export function isFakeCheckoutEnabled(env: NodeJS.ProcessEnv): boolean {
  return env.PAYMENT_MODE === 'simulated';
}
