import { envSchema } from './env.validation.js';

const DATABASE_URL = 'postgres://user:pass@localhost:5432/db';
const JWT_SECRET = 'x'.repeat(32);
const valid = { DATABASE_URL, JWT_SECRET };

describe('envSchema', () => {
  it('accepts a postgres URL and applies defaults', () => {
    expect(envSchema.parse(valid)).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL,
      JWT_SECRET,
    });
  });

  it('converts PORT from a string', () => {
    expect(envSchema.parse({ ...valid, PORT: '8080' }).PORT).toBe(8080);
  });

  it('rejects a JWT_SECRET shorter than 32 bytes', () => {
    expect(
      envSchema.safeParse({ DATABASE_URL, JWT_SECRET: 'short' }).success,
    ).toBe(false);
  });

  it('rejects a missing DATABASE_URL', () => {
    expect(envSchema.safeParse({}).success).toBe(false);
  });

  it('rejects a DATABASE_URL that is not postgres', () => {
    expect(
      envSchema.safeParse({ DATABASE_URL: 'mysql://user:pass@localhost/db' })
        .success,
    ).toBe(false);
    expect(envSchema.safeParse({ DATABASE_URL: 'not a url' }).success).toBe(
      false,
    );
  });
});

describe('envSchema: fake payment gateway (development only)', () => {
  const fake = {
    ...valid,
    PAYMENT_FAKE_GATEWAY: 'true',
    PAYMENT_WEBHOOK_SECRET: 's'.repeat(16),
  };

  it('is off by default', () => {
    expect(envSchema.parse(valid).PAYMENT_FAKE_GATEWAY).toBe(false);
  });

  it('can be enabled in development with a webhook secret', () => {
    expect(envSchema.parse(fake).PAYMENT_FAKE_GATEWAY).toBe(true);
  });

  it('can never be enabled in production', () => {
    expect(
      envSchema.safeParse({ ...fake, NODE_ENV: 'production' }).success,
    ).toBe(false);
  });

  it('needs a webhook secret', () => {
    expect(
      envSchema.safeParse({ ...fake, PAYMENT_WEBHOOK_SECRET: undefined })
        .success,
    ).toBe(false);
  });

  it('MAIL_TIME_ZONE defaults to UTC and must be an IANA zone', () => {
    expect(envSchema.parse(fake).MAIL_TIME_ZONE).toBe('UTC');
    expect(envSchema.parse({ ...fake, MAIL_TIME_ZONE: 'Asia/Amman' }).MAIL_TIME_ZONE).toBe('Asia/Amman');
    expect(envSchema.safeParse({ ...fake, MAIL_TIME_ZONE: 'Mars/Base' }).success).toBe(false);
  });

    it('defaults TRUST_PROXY_HOPS to 0 and reads a number', () => {
    expect(envSchema.parse(valid).TRUST_PROXY_HOPS).toBe(0);
    expect(envSchema.parse({ ...valid, TRUST_PROXY_HOPS: '2' }).TRUST_PROXY_HOPS).toBe(2);
  });

  it('rejects a negative or huge TRUST_PROXY_HOPS', () => {
    expect(envSchema.safeParse({ ...valid, TRUST_PROXY_HOPS: '-1' }).success).toBe(false);
    expect(envSchema.safeParse({ ...valid, TRUST_PROXY_HOPS: '50' }).success).toBe(false);
  });
});
