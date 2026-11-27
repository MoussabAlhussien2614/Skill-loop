import { z } from 'zod';

/**
 * Environment variables the app needs. ConfigModule validates them at startup,
 * so a missing or malformed value stops the app before it serves anything.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: 'DATABASE_URL must be a postgres:// connection URL',
  }),
});

export type Env = z.infer<typeof envSchema>;
