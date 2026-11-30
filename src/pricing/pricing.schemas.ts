import { z } from 'zod';
import { COMPLEXITIES, SESSION_LEVELS } from './pricing.constants.js';

/**
 * GET /pricing/quote query (SRS 7.5). SESSION needs durationMinutes and level,
 * DELIVERABLE needs complexity; parameters of the other type are dropped.
 * The allowed durations (60 / 120) are the setting `services.session_durations`,
 * checked by PricingService so the admin can change them in one place.
 */
export const quoteQuerySchema = z.discriminatedUnion('type', [
  z.object({
    categoryId: z.uuid(),
    type: z.literal('SESSION'),
    durationMinutes: z.coerce.number().int().positive(),
    level: z.enum(SESSION_LEVELS),
  }),
  z.object({
    categoryId: z.uuid(),
    type: z.literal('DELIVERABLE'),
    complexity: z.enum(COMPLEXITIES),
  }),
]);

export type QuoteQuery = z.infer<typeof quoteQuerySchema>;
