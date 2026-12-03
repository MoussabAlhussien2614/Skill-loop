import {
  FAKE_SIGNATURE_HEADER,
  FakePaymentGateway,
} from './fake-payment-gateway.js';
import { WebhookParseError } from './payment-gateway.js';

const SECRET = 'test-webhook-secret-1234';
const gateway = new FakePaymentGateway(SECRET, 'http://localhost:3000');

const body = Buffer.from(
  JSON.stringify({
    reference: 'fake_1',
    status: 'paid',
    amountCents: 2000,
    currency: 'USD',
  }),
);
const signed = {
  [FAKE_SIGNATURE_HEADER]: FakePaymentGateway.sign(SECRET, body),
};

describe('FakePaymentGateway', () => {
  it('gives a checkout page on our own API and a unique reference', async () => {
    const a = await gateway.createCheckout({
      paymentId: 'p',
      amountCents: 2000,
      currency: 'USD',
      description: 'x',
      returnUrl: 'http://x',
    });
    const b = await gateway.createCheckout({
      paymentId: 'p',
      amountCents: 2000,
      currency: 'USD',
      description: 'x',
      returnUrl: 'http://x',
    });
    expect(a.reference).toMatch(/^fake_[0-9a-f-]{36}$/);
    expect(a.reference).not.toBe(b.reference);
    expect(a.checkoutUrl).toBe(
      `http://localhost:3000/api/v1/payments/simulated-checkout/${a.reference}`,
    );
  });

  describe('verifyWebhook', () => {
    it('accepts the HMAC-SHA256 of the raw body', () => {
      expect(gateway.verifyWebhook(body, signed)).toBe(true);
    });

    it.each([
      ['no signature', {}],
      ['a signature that is not hex', { [FAKE_SIGNATURE_HEADER]: 'nope' }],
      [
        'a signature made with another secret',
        {
          [FAKE_SIGNATURE_HEADER]: FakePaymentGateway.sign(
            'other-secret-123456',
            body,
          ),
        },
      ],
    ])('rejects %s', (_label, headers) => {
      expect(gateway.verifyWebhook(body, headers)).toBe(false);
    });

    it('rejects a body changed after signing', () => {
      const tampered = Buffer.from(body.toString().replace('2000', '1'));
      expect(gateway.verifyWebhook(tampered, signed)).toBe(false);
    });
  });

  describe('parseWebhook', () => {
    it('reads a paid and a failed confirmation', () => {
      expect(gateway.parseWebhook(body)).toMatchObject({
        outcome: 'PAID',
        reference: 'fake_1',
        paymentId: null,
        amountCents: 2000,
        currency: 'USD',
      });
      const failed = Buffer.from(
        JSON.stringify({
          reference: 'fake_1',
          status: 'failed',
          amountCents: 2000,
          currency: 'USD',
          failureReason: 'Declined',
        }),
      );
      expect(gateway.parseWebhook(failed)).toMatchObject({
        outcome: 'FAILED',
        failureReason: 'Declined',
      });
    });

    it('throws WebhookParseError for a malformed body', () => {
      expect(() => gateway.parseWebhook(Buffer.from('not json'))).toThrow(
        WebhookParseError,
      );
      expect(() =>
        gateway.parseWebhook(Buffer.from('{"status":"paid"}')),
      ).toThrow(WebhookParseError);
    });
  });
});
