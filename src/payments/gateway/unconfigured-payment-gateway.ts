import {
  PaymentGateway,
  type CheckoutSession,
  type WebhookEvent,
} from './payment-gateway.js';

/**
 * Used when no real gateway is set up (and the fake one is off): buying fails
 * and every webhook is refused. Fails closed until the gateway is chosen.
 */
export class UnconfiguredPaymentGateway extends PaymentGateway {
  readonly name = 'none';

  createCheckout(): Promise<CheckoutSession> {
    return Promise.reject(new Error('No payment gateway is configured'));
  }

  verifyWebhook(): boolean {
    return false;
  }

  parseWebhook(): WebhookEvent {
    throw new Error('No payment gateway is configured');
  }
}
