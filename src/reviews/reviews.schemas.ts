import { z } from 'zod';

/** OpenAPI CreateReviewRequest (REV-02): 1-5 stars and an optional comment. */
export const createReviewSchema = z.strictObject({
  rating: z.number().int().min(1).max(5),
  comment: z
    .string()
    .trim()
    .max(500)
    .optional()
    // An empty comment is no comment.
    .transform((comment) => (comment ? comment : null)),
});
export type CreateReviewInput = z.infer<typeof createReviewSchema>;

/** OpenAPI ReviewVisibilityRequest (REV-04, ADM-08). */
export const reviewVisibilitySchema = z.strictObject({
  isHidden: z.boolean(),
});
export type ReviewVisibilityInput = z.infer<typeof reviewVisibilitySchema>;
