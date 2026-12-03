import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { z } from 'zod';
import {
  PaymentGateway,
  WebhookParseError,
  type CheckoutRequest,
  type CheckoutSession,
  type WebhookEvent,
} from './payment-gateway.js';

export const FAKE_SIGNATURE_HEADER = 'x-fake-signature';

/** The webhook body the fake gateway sends. */
const fakeWebhookSchema = z.object({
  reference: z.string().min(1),
  paymentId: z.uuid().nullable().optional(),
  status: z.enum(['paid', 'failed']),
  amountCents: z.number().int(),
  currency: z.string().length(3),
  failureReason: z.string().max(500).nullable().optional(),
});
export type FakeWebhookBody = z.infer<typeof fakeWebhookSchema>;

/**
 * The simulated gateway (PAYMENT_MODE=simulated, allowed in production for
 * the demo): no real money. Its checkout page is our own
 * /payments/simulated-checkout/{reference}, with Pay and Fail buttons that
 * send a webhook signed like a real gateway would (HMAC-SHA256 of the raw
 * body with PAYMENT_WEBHOOK_SECRET). Stored gateway name stays `fake`.
 */
export class FakePaymentGateway extends PaymentGateway {
  readonly name = 'fake';

  constructor(
    private readonly webhookSecret: string,
    /** The API's own public URL, e.g. http://localhost:3000. */
    private readonly apiUrl: string,
  ) {
    super();
  }

  createCheckout(_request: CheckoutRequest): Promise<CheckoutSession> {
    const reference = `fake_${randomUUID()}`;
    return Promise.resolve({
      reference,
      checkoutUrl: new URL(
        `/api/v1/payments/simulated-checkout/${reference}`,
        this.apiUrl,
      ).toString(),
    });
  }

  verifyWebhook(rawBody: Buffer, headers: IncomingHttpHeaders): boolean {
    const given = headers[FAKE_SIGNATURE_HEADER];
    if (typeof given !== 'string' || !/^[0-9a-f]{64}$/.test(given))
      return false;
    const expected = FakePaymentGateway.sign(this.webhookSecret, rawBody);
    return timingSafeEqual(
      Buffer.from(given, 'hex'),
      Buffer.from(expected, 'hex'),
    );
  }

  parseWebhook(rawBody: Buffer): WebhookEvent {
    let json: unknown;
    try {
      json = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new WebhookParseError('Webhook body is not JSON');
    }
    const parsed = fakeWebhookSchema.safeParse(json);
    if (!parsed.success) throw new WebhookParseError(parsed.error.message);
    const body = parsed.data;
    return {
      outcome: body.status === 'paid' ? 'PAID' : 'FAILED',
      reference: body.reference,
      paymentId: body.paymentId ?? null,
      amountCents: body.amountCents,
      currency: body.currency,
      failureReason: body.failureReason ?? null,
      payload: body,
    };
  }

  /** The signature header value for a body (used by the dev page and tests). */
  static sign(secret: string, rawBody: Buffer | string): string {
    return createHmac('sha256', secret).update(rawBody).digest('hex');
  }
}
