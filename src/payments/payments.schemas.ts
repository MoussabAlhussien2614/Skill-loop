import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';
import { PAYMENT_STATUSES } from './payment.entity.js';

/**
 * A path on our own site: starts with one "/" and never "//" or "/\"
 * (browsers read both as another host), no spaces or control characters.
 * So it can't be used to send the member to another site.
 */
// oxlint-disable-next-line no-control-regex -- rejecting control characters is the point
const RELATIVE_PATH = /^\/(?![/\\])[^\s\\\u0000-\u001f\u007f]*$/;

export const relativePathSchema = z
  .string()
  .max(300)
  .regex(
    RELATIVE_PATH,
    'Must be a relative path on this site, like /services/123',
  );

/** POST /payments body (OpenAPI CreatePaymentRequest, PAY-04). */
export const createPaymentSchema = z.object({
  packageId: z.uuid(),
  acceptTerms: z.literal(true, {
    error:
      'You must accept that bought points cannot be refunded or turned into money',
  }),
  returnTo: relativePathSchema.optional(),
});
export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;

/** GET /payments query. */
export const myPaymentsQuerySchema = pageQuerySchema.extend({
  status: z.enum(PAYMENT_STATUSES).optional(),
});
export type MyPaymentsQuery = z.infer<typeof myPaymentsQuerySchema>;

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** `to=2026-11-30` means "until the end of that day" (UTC); a full date-time is used as given. */
const endOfDayIfDateOnly = (value: unknown) =>
  typeof value === 'string' && DATE_ONLY.test(value)
    ? `${value}T23:59:59.999Z`
    : value;

/** GET /admin/payments query: status, member, date range (ADM-13). */
export const adminPaymentsQuerySchema = pageQuerySchema.extend({
  status: z.enum(PAYMENT_STATUSES).optional(),
  userId: z.uuid().optional(),
  from: z.coerce.date().optional(),
  to: z.preprocess(endOfDayIfDateOnly, z.coerce.date().optional()),
});
export type AdminPaymentsQuery = z.infer<typeof adminPaymentsQuerySchema>;

const packageFields = {
  code: z
    .string()
    .trim()
    .min(2)
    .max(30)
    .regex(/^[A-Z0-9_]+$/, 'Use capital letters, digits and _'),
  nameAr: z.string().trim().min(2).max(40),
  nameEn: z.string().trim().min(2).max(40),
  points: z.number().int().min(1),
  priceCents: z.number().int().min(1),
  currency: z
    .string()
    .length(3)
    .regex(/^[A-Z]{3}$/, 'ISO 4217 code, like USD'),
  isActive: z.boolean(),
  sortOrder: z.number().int(),
};

/** POST /admin/point-packages (OpenAPI PointPackageCreate). */
export const createPointPackageSchema = z.object({
  ...packageFields,
  isActive: packageFields.isActive.default(true),
  sortOrder: packageFields.sortOrder.default(0),
});
export type CreatePointPackageInput = z.infer<typeof createPointPackageSchema>;

/** PATCH /admin/point-packages/{id}: only the fields to change (OpenAPI PointPackageUpdate). */
export const updatePointPackageSchema = z.object(packageFields).partial();
export type UpdatePointPackageInput = z.infer<typeof updatePointPackageSchema>;
