import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';

/**
 * The GET /matches query (SRS 8.3 step 1, OpenAPI v1.4.0): the category the
 * member wants (required), an optional keyword, and the usual page.
 * Whether the category exists and is active is checked in the service.
 */
export const matchesQuerySchema = pageQuerySchema.extend({
  wantCategoryId: z.uuid(),
  keyword: z.string().trim().min(2).max(50).optional(),
});
export type MatchesQuery = z.infer<typeof matchesQuerySchema>;
