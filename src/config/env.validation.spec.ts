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

describe('envSchema: PAYMENT_MODE', () => {
  const fake = {
    ...valid,
    PAYMENT_MODE: 'simulated',
    PAYMENT_WEBHOOK_SECRET: 's'.repeat(16),
  };
  const production = {
    ...fake,
    NODE_ENV: 'production',
    STORAGE_SIGNING_KEY: 'k'.repeat(32),
    PAYMENT_WEBHOOK_SECRET: 's'.repeat(32),
  };

  it('is disabled by default', () => {
    expect(envSchema.parse(valid).PAYMENT_MODE).toBe('disabled');
  });

  it('can be simulated in development with a 16+ character webhook secret', () => {
    expect(envSchema.parse(fake).PAYMENT_MODE).toBe('simulated');
  });

  it('can be simulated in production, only with a 32+ character secret', () => {
    expect(envSchema.parse(production).PAYMENT_MODE).toBe('simulated');
    const short = envSchema.safeParse({ ...production, PAYMENT_WEBHOOK_SECRET: 's'.repeat(31) });
    expect(short.success).toBe(false);
    expect(short.error?.issues[0].path).toEqual(['PAYMENT_WEBHOOK_SECRET']);
  });

  it('needs a webhook secret, and refuses an unknown mode', () => {
    expect(
      envSchema.safeParse({ ...fake, PAYMENT_WEBHOOK_SECRET: undefined })
        .success,
    ).toBe(false);
    expect(envSchema.safeParse({ ...fake, PAYMENT_MODE: 'true' }).success).toBe(false);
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

  it('defaults AUTO_VERIFY_EMAIL to false and parses boolean strings', () => {
    expect(envSchema.parse(valid).AUTO_VERIFY_EMAIL).toBe(false);
    expect(envSchema.parse({ ...valid, AUTO_VERIFY_EMAIL: 'true' }).AUTO_VERIFY_EMAIL).toBe(true);
    expect(envSchema.parse({ ...valid, AUTO_VERIFY_EMAIL: 'false' }).AUTO_VERIFY_EMAIL).toBe(false);
  });

  const productionBase = {
    ...valid,
    NODE_ENV: 'production',
    STORAGE_SIGNING_KEY: 'k'.repeat(32),
    AUTO_VERIFY_EMAIL: 'true',
  };

  it('rejects AUTO_VERIFY_EMAIL=true in production by default', () => {
    const res = envSchema.safeParse(productionBase);
    expect(res.success).toBe(false);
    expect(res.error?.issues[0].path).toEqual(['AUTO_VERIFY_EMAIL']);
  });

  it('accepts AUTO_VERIFY_EMAIL=true in production only with the explicit demo opt-in', () => {
    const res = envSchema.safeParse({
      ...productionBase,
      ALLOW_AUTO_VERIFY_IN_PRODUCTION: 'true',
    });
    expect(res.success).toBe(true);
    expect(res.data?.AUTO_VERIFY_EMAIL).toBe(true);
  });

  it('accepts AUTO_VERIFY_EMAIL=true outside production', () => {
    expect(
      envSchema.safeParse({ ...valid, AUTO_VERIFY_EMAIL: 'true' }).success,
    ).toBe(true);
  });

  it('rejects a REGISTER_LIMIT_PER_HOUR that is zero, negative or not a whole number', () => {
    for (const value of ['0', '-5', '1.5', 'abc']) {
      expect(
        envSchema.safeParse({ ...valid, REGISTER_LIMIT_PER_HOUR: value }).success,
      ).toBe(false);
    }
    expect(
      envSchema.parse({ ...valid, REGISTER_LIMIT_PER_HOUR: '25' })
        .REGISTER_LIMIT_PER_HOUR,
    ).toBe(25);
  });

  it('rejects a MAIL_PORT outside 1-65535', () => {
    for (const value of ['0', '70000', '-1', '25.5']) {
      expect(envSchema.safeParse({ ...valid, MAIL_PORT: value }).success).toBe(false);
    }
  });
});
