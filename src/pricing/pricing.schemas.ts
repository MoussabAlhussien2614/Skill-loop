import { z } from 'zod';
import {
  COMPLEXITIES,
  SESSION_DURATIONS,
  SESSION_LEVELS,
} from './pricing.constants.js';

/**
 * GET /pricing/quote query (SRS 7.5). SESSION needs durationMinutes and level,
 * DELIVERABLE needs complexity; parameters of the other type are dropped.
 */
export const quoteQuerySchema = z.discriminatedUnion('type', [
  z.object({
    categoryId: z.uuid(),
    type: z.literal('SESSION'),
    durationMinutes: z.coerce.number().pipe(z.literal(SESSION_DURATIONS)),
    level: z.enum(SESSION_LEVELS),
  }),
  z.object({
    categoryId: z.uuid(),
    type: z.literal('DELIVERABLE'),
    complexity: z.enum(COMPLEXITIES),
  }),
]);

export type QuoteQuery = z.infer<typeof quoteQuerySchema>;
