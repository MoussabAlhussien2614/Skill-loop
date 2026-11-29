import { z } from 'zod';

/**
 * Environment variables the app needs. ConfigModule validates them at startup,
 * so a missing or malformed value stops the app before it serves anything.
 */
export const envSchema = z.object({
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
  APP_URL: z.url().default('http://localhost:5173'), // frontend base URL, used in email links
  MAIL_FROM: z.string().default('Mahara bi Mahara <no-reply@localhost>'),
  MAIL_HOST: z.string().optional(), // empty = log emails to the console
  MAIL_PORT: z.coerce.number().default(1025),
  MAIL_USER: z.string().optional(),
  MAIL_PASSWORD: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;
