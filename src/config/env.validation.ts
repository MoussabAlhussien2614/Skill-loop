import { z } from 'zod';

/** "true" / "false" from the environment (anything else is an error). */
const booleanFlag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

/** A comma-separated list of origins, e.g. "http://localhost:5173,https://app.example.com". */
const originList = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  )
  .pipe(
    z.array(
      // Zod still runs the refine after z.url() fails, hence the canParse guard.
      z
        .url()
        .refine(
          (origin) => URL.canParse(origin) && new URL(origin).origin === origin,
          {
            error:
              'CORS_ORIGINS items must be bare origins like https://app.example.com (no path, no trailing slash)',
          },
        ),
    ),
  );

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
    /** Browser origins allowed to call the API. Empty = no cross-origin access. */
    CORS_ORIGINS: originList,
    /** The website, where the payment gateway sends the member back (PAY-08). */
    FRONTEND_URL: z.url().default('http://localhost:5173'),
    /** This API's public URL (the fake gateway's checkout page lives here). */
    API_URL: z.url().default('http://localhost:3000'),
    /**
     * Development only: a fake payment gateway with a Pay/Fail page, so the
     * buying flow can be tried end to end before a real gateway is chosen.
     */
    PAYMENT_FAKE_GATEWAY: booleanFlag,
    /** Secret the gateway signs its webhooks with (PAY-R3). */
    PAYMENT_WEBHOOK_SECRET: z.string().min(16).optional(),
  })
  .superRefine((env, ctx) => {
    if (env.PAYMENT_FAKE_GATEWAY && env.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_FAKE_GATEWAY'],
        message: 'The fake payment gateway cannot be enabled in production',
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
