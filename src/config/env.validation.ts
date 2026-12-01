import { z } from 'zod';
import { isValidTimeZone } from '../mail/mail-dates.js';

/** "true" / "false" from the environment (anything else is an error). */
const booleanFlag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

/**
 * Environment variables the app needs. ConfigModule validates them at startup,
 * so a missing or malformed value stops the app before it serves anything.
 */
export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z.url({
      protocol: /^postgres(ql)?$/,
      error: 'DATABASE_URL must be a postgres:// connection URL',
    }),
    JWT_SECRET: z.string().refine((v) => Buffer.byteLength(v) >= 32, {
      error:
        'JWT_SECRET must be at least 32 bytes (generate one: openssl rand -base64 32)',
    }),
    APP_URL: z.url().default('http://localhost:5173'), // frontend base URL, used in email links and payment returns
    MAIL_FROM: z.string().default('Mahara bi Mahara <no-reply@localhost>'),
    MAIL_HOST: z.string().optional(), // empty = log emails to the console
    MAIL_PORT: z.coerce.number().default(1025),
    MAIL_USER: z.string().optional(),
    MAIL_PASSWORD: z.string().optional(),
    /** IANA zone for dates written in emails, e.g. Asia/Amman. The API stays in UTC. */
    MAIL_TIME_ZONE: z.string().default('UTC').refine(isValidTimeZone, {
      error: 'MAIL_TIME_ZONE must be an IANA time zone, e.g. UTC or Asia/Amman',
    }),
    REGISTER_LIMIT_PER_HOUR: z.coerce.number().default(10),
    /** This API's public URL (the fake gateway's checkout page lives here). */
    API_URL: z.url().default('http://localhost:3000'),
    /**
     * Development only: a fake payment gateway with a Pay/Fail page, so the
     * buying flow can be tried end to end before a real gateway is chosen.
     */
    PAYMENT_FAKE_GATEWAY: booleanFlag,
    /** Secret the gateway signs its webhooks with (PAY-R3). */
    PAYMENT_WEBHOOK_SECRET: z.string().min(16).optional(),
    /** Private folder for uploaded files (LocalStorageService), outside the code (NFR-04). */
    STORAGE_LOCAL_ROOT: z.string().min(1).default('./storage'),
    /** HMAC key for signed file links. Required in production. */
    STORAGE_SIGNING_KEY: z
      .string()
      .min(
        32,
        'STORAGE_SIGNING_KEY must be at least 32 characters (openssl rand -base64 32)',
      )
      .optional(),
    // How many reverse proxies sit in front of the API (0 = none, so X-Forwarded-For is ignored).
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  })
  .superRefine((env, ctx) => {
    if (env.PAYMENT_FAKE_GATEWAY && env.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_FAKE_GATEWAY'],
        message: 'The fake payment gateway cannot be enabled in production',
      });
    }
    if (env.NODE_ENV === 'production' && !env.STORAGE_SIGNING_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['STORAGE_SIGNING_KEY'],
        message: 'STORAGE_SIGNING_KEY is required in production',
      });
    }
    if (env.PAYMENT_FAKE_GATEWAY && !env.PAYMENT_WEBHOOK_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_WEBHOOK_SECRET'],
        message:
          'PAYMENT_WEBHOOK_SECRET is required when PAYMENT_FAKE_GATEWAY=true',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;
