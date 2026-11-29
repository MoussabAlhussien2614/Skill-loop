import { envSchema } from './env.validation.js';

const DATABASE_URL = 'postgres://user:pass@localhost:5432/skill_loop';
const JWT_SECRET = 'x'.repeat(32);
const REQUIRED = { DATABASE_URL, JWT_SECRET };

describe('envSchema', () => {
  it('accepts a postgres URL and applies defaults', () => {
    expect(envSchema.parse(REQUIRED)).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL,
      JWT_SECRET,
      CORS_ORIGINS: [],
      FRONTEND_URL: 'http://localhost:5173',
      API_URL: 'http://localhost:3000',
      PAYMENT_FAKE_GATEWAY: false,
    });
  });

  it('converts PORT from a string', () => {
    expect(envSchema.parse({ ...REQUIRED, PORT: '8080' }).PORT).toBe(8080);
  });

  it('rejects a missing DATABASE_URL', () => {
    expect(envSchema.safeParse({ JWT_SECRET }).success).toBe(false);
  });

  it('rejects a DATABASE_URL that is not postgres', () => {
    expect(
      envSchema.safeParse({
        JWT_SECRET,
        DATABASE_URL: 'mysql://user:pass@localhost/db',
      }).success,
    ).toBe(false);
    expect(
      envSchema.safeParse({ JWT_SECRET, DATABASE_URL: 'not a url' }).success,
    ).toBe(false);
  });

  describe('CORS_ORIGINS', () => {
    it('splits a comma-separated allow-list', () => {
      expect(
        envSchema.parse({
          ...REQUIRED,
          CORS_ORIGINS: 'http://localhost:5173, https://app.example.com',
        }).CORS_ORIGINS,
      ).toEqual(['http://localhost:5173', 'https://app.example.com']);
    });

    it('rejects something that is not a bare origin', () => {
      for (const CORS_ORIGINS of [
        '*',
        'https://app.example.com/',
        'https://app.example.com/path',
      ]) {
        expect(envSchema.safeParse({ ...REQUIRED, CORS_ORIGINS }).success).toBe(
          false,
        );
      }
    });
  });

  describe('fake payment gateway', () => {
    const fake = {
      ...REQUIRED,
      PAYMENT_FAKE_GATEWAY: 'true',
      PAYMENT_WEBHOOK_SECRET: 's'.repeat(16),
    };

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
  });
});
