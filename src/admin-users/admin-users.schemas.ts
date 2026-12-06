import { z } from 'zod';
import { USER_ROLES } from '../auth/permissions.js';
import { pageQuerySchema } from '../common/pagination.js';

/** GET /admin/users (ADM-05): `q` on name, email or phone. An empty `q` means no text filter. */
export const adminUsersQuerySchema = pageQuerySchema.extend({
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((value) => value || undefined),
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  role: z.enum(USER_ROLES).optional(),
});
export type AdminUsersQuery = z.infer<typeof adminUsersQuerySchema>;

const reason = z.string().trim().min(5).max(300);

/** POST /admin/users/{id}/suspend (OpenAPI SuspendRequest). */
export const suspendSchema = z.strictObject({ reason });
export type SuspendInput = z.infer<typeof suspendSchema>;

/**
 * POST /admin/users/{id}/points-adjustment (OpenAPI PointsAdjustmentRequest).
 * No business cap (approved); the range only keeps the value inside the
 * database's integer columns.
 */
export const pointsAdjustmentSchema = z.strictObject({
  amount: z
    .number()
    .int()
    .min(-2_147_483_648)
    .max(2_147_483_647)
    .refine((value) => value !== 0, 'Cannot be 0'),
  reason,
});
export type PointsAdjustmentInput = z.infer<typeof pointsAdjustmentSchema>;
