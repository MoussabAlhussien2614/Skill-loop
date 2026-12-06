import { z } from 'zod';
import { isValidTimeZone } from '../mail/mail-dates.js';

export const PAYMENT_MODES = ['disabled', 'simulated'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

/** "true"/"1" and "false"/"0"/"" (any case) become booleans; anything else is left for z.boolean() to reject. */
const booleanFlag = z.preprocess((val) => {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const normalized = val.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0' || normalized === '') return false;
  }
  return val;
}, z.boolean());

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
    // Blank uses the console in development and disables outgoing mail in production.
    MAIL_HOST: z.string().optional(),
    MAIL_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
    MAIL_USER: z.string().optional(),
    MAIL_PASSWORD: z.string().optional(),
    /** IANA zone for dates written in emails, e.g. Asia/Amman. The API stays in UTC. */
    MAIL_TIME_ZONE: z.string().default('UTC').refine(isValidTimeZone, {
      error: 'MAIL_TIME_ZONE must be an IANA time zone, e.g. UTC or Asia/Amman',
    }),
    REGISTER_LIMIT_PER_HOUR: z.coerce.number().int().min(1).default(10),
    /** TEMPORARY demo setting: new members start with a verified email (no SMTP yet). */
    AUTO_VERIFY_EMAIL: booleanFlag.default(false),
    /**
     * Production refuses AUTO_VERIFY_EMAIL=true unless this is also true, so it is
     * a deliberate choice for the demo server and never an accident. Remove it
     * (and the check below) once real SMTP works.
     */
    ALLOW_AUTO_VERIFY_IN_PRODUCTION: booleanFlag.default(false),
    /** This API's public URL (the simulated checkout page lives here). */
    API_URL: z.url().default('http://localhost:3000'),
    /**
     * `disabled`: no gateway, buying fails closed. `simulated`: our own
     * checkout page with Pay / Fail buttons, no real money (allowed in
     * production for the demo, with a 32+ character webhook secret).
     */
    PAYMENT_MODE: z.enum(PAYMENT_MODES).default('disabled'),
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
    if (env.NODE_ENV === 'production' && !env.STORAGE_SIGNING_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['STORAGE_SIGNING_KEY'],
        message: 'STORAGE_SIGNING_KEY is required in production',
      });
    }
    if (env.PAYMENT_MODE === 'simulated' && !env.PAYMENT_WEBHOOK_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_WEBHOOK_SECRET'],
        message:
          'PAYMENT_WEBHOOK_SECRET is required when PAYMENT_MODE=simulated',
      });
    }
    // On a public server, whoever knows the secret can sign a webhook and add points.
    if (
      env.PAYMENT_MODE === 'simulated' &&
      env.NODE_ENV === 'production' &&
      env.PAYMENT_WEBHOOK_SECRET &&
      env.PAYMENT_WEBHOOK_SECRET.length < 32
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_WEBHOOK_SECRET'],
        message:
          'PAYMENT_WEBHOOK_SECRET must be at least 32 characters in production (openssl rand -base64 32)',
      });
    }
    // With no email check, anyone can farm welcome points with fake emails.
    if (
      env.NODE_ENV === 'production' &&
      env.AUTO_VERIFY_EMAIL &&
      !env.ALLOW_AUTO_VERIFY_IN_PRODUCTION
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTO_VERIFY_EMAIL'],
        message:
          'AUTO_VERIFY_EMAIL must not be enabled in production (demo servers: also set ALLOW_AUTO_VERIFY_IN_PRODUCTION=true)',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;
