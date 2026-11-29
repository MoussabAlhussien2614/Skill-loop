import { isFakeCheckoutEnabled } from './fake-checkout/fake-checkout.module.js';
import { createPaymentSchema, relativePathSchema } from './payments.schemas.js';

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
  it('is on only with the flag, and never in production', () => {
    expect(
      isFakeCheckoutEnabled({
        PAYMENT_FAKE_GATEWAY: 'true',
        NODE_ENV: 'development',
      }),
    ).toBe(true);
    expect(
      isFakeCheckoutEnabled({
        PAYMENT_FAKE_GATEWAY: 'true',
        NODE_ENV: 'production',
      }),
    ).toBe(false);
    expect(isFakeCheckoutEnabled({ NODE_ENV: 'development' })).toBe(false);
    expect(isFakeCheckoutEnabled({ PAYMENT_FAKE_GATEWAY: 'false' })).toBe(
      false,
    );
  });
});
