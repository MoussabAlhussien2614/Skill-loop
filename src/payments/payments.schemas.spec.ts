import { isFakeCheckoutEnabled } from './fake-checkout/fake-checkout.module.js';
import {
  adminPaymentsQuerySchema,
  createPaymentSchema,
  relativePathSchema,
} from './payments.schemas.js';

const PACKAGE_ID = '7a1e5c00-0000-4000-8000-000000000001';

describe('createPaymentSchema', () => {
  it('needs acceptTerms to be exactly true (PAY-04)', () => {
    expect(
      createPaymentSchema.safeParse({
        packageId: PACKAGE_ID,
        acceptTerms: true,
      }).success,
    ).toBe(true);
    expect(
      createPaymentSchema.safeParse({
        packageId: PACKAGE_ID,
        acceptTerms: false,
      }).success,
    ).toBe(false);
    expect(
      createPaymentSchema.safeParse({
        packageId: PACKAGE_ID,
        acceptTerms: 'true',
      }).success,
    ).toBe(false);
    expect(
      createPaymentSchema.safeParse({ packageId: PACKAGE_ID }).success,
    ).toBe(false);
  });
});

describe('returnTo: relative paths on our site only', () => {
  it.each([
    '/wallet',
    '/services/3f6c2a9e-8b1d-4c7a-9e2f-1a2b3c4d5e6f',
    '/services/1?note=kept',
  ])('accepts %s', (path) => {
    expect(relativePathSchema.safeParse(path).success).toBe(true);
  });

  it.each([
    'https://evil.example.com',
    '//evil.example.com',
    '/\\evil.example.com',
    'services/1',
    'javascript:alert(1)',
    '/with space',
    '/line\nbreak',
    `/${'a'.repeat(300)}`,
  ])('rejects %j', (path) => {
    expect(relativePathSchema.safeParse(path).success).toBe(false);
  });
});

describe('isFakeCheckoutEnabled', () => {
  it('is on only with PAYMENT_MODE=simulated, production included (the demo)', () => {
    expect(isFakeCheckoutEnabled({ PAYMENT_MODE: 'simulated' })).toBe(true);
    expect(
      isFakeCheckoutEnabled({
        PAYMENT_MODE: 'simulated',
        NODE_ENV: 'production',
      }),
    ).toBe(true);
    expect(isFakeCheckoutEnabled({ PAYMENT_MODE: 'disabled' })).toBe(false);
    expect(isFakeCheckoutEnabled({ NODE_ENV: 'development' })).toBe(false);
    // The old flag does nothing any more.
    expect(isFakeCheckoutEnabled({ PAYMENT_FAKE_GATEWAY: 'true' })).toBe(false);
  });
});

describe('adminPaymentsQuerySchema: the date range (ADM-13)', () => {
  it('a date-only `to` covers that whole day (UTC); a date-time is used as given', () => {
    expect(adminPaymentsQuerySchema.parse({ to: '2026-11-30' }).to).toEqual(
      new Date('2026-11-30T23:59:59.999Z'),
    );
    expect(
      adminPaymentsQuerySchema.parse({ to: '2026-11-30T10:00:00Z' }).to,
    ).toEqual(new Date('2026-11-30T10:00:00Z'));
    expect(adminPaymentsQuerySchema.parse({ from: '2026-11-30' }).from).toEqual(
      new Date('2026-11-30T00:00:00Z'),
    );
    expect(adminPaymentsQuerySchema.parse({}).to).toBeUndefined();
    expect(
      adminPaymentsQuerySchema.safeParse({ to: 'yesterday' }).success,
    ).toBe(false);
  });
});
