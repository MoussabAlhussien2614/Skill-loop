import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';
import { VERIFICATION_STATUSES } from './verification-request.entity.js';

/** OpenAPI VerificationLink. */
export const verificationLinkSchema = z.object({
  name: z.string().trim().min(2).max(40),
  url: z
    .url({ protocol: /^https$/, error: 'Must start with https://' })
    .max(500),
});

/**
 * POST /me/verification body (OpenAPI CreateVerificationRequest). The upper
 * limit on links is the `badge.max_links` setting, checked by the service so
 * the setting stays the one place it is defined.
 */
export const createVerificationSchema = z.object({
  links: z.array(verificationLinkSchema).min(1),
  note: z.string().trim().max(500).optional(),
});
export type CreateVerificationInput = z.infer<typeof createVerificationSchema>;

/** Reject and remove-badge body (OpenAPI ReasonRequest). */
export const reasonSchema = z.object({
  reason: z.string().trim().min(10).max(500),
});
export type ReasonInput = z.infer<typeof reasonSchema>;

/** GET /admin/verification-requests query: status defaults to PENDING. */
export const adminVerificationListSchema = pageQuerySchema.extend({
  status: z.enum(VERIFICATION_STATUSES).default('PENDING'),
});
export type AdminVerificationListQuery = z.infer<
  typeof adminVerificationListSchema
>;
