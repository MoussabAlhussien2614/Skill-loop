import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';
import {
  COMPLEXITIES,
  SERVICE_TYPES,
  SESSION_LEVELS,
} from '../pricing/pricing.constants.js';
import {
  SEARCH_SORTS,
  SERVICE_STATUSES,
  SESSION_MODES,
} from './services.constants.js';

/*
 * Request schemas for the services routes (OpenAPI CreateServiceRequest,
 * UpdateServiceRequest, ServiceStatusRequest and the GET /services query).
 * The allowed session lengths (60 / 120) are the setting
 * `services.session_durations`, checked by PricingService (one place).
 */

const title = z.string().trim().min(5).max(100);
const description = z.string().trim().min(20).max(2000);
const customCategoryName = z.string().trim().min(2).max(50);
const pricePoints = z.number().int().min(1);
const durationMinutes = z.number().int().positive();
const deliveryDays = z.number().int().min(1).max(30);

/** A field of the other service type: absent or null (OpenAPI: "must be empty"). */
const empty = (type: string) =>
  z.null({ error: `Must be empty for a ${type} service` }).optional();

const createBase = {
  categoryId: z.uuid(),
  customCategoryName: customCategoryName.optional(),
  title,
  description,
  pricePoints,
};

export const createServiceSchema = z.discriminatedUnion('type', [
  z.strictObject({
    ...createBase,
    type: z.literal('SESSION'),
    durationMinutes,
    level: z.enum(SESSION_LEVELS),
    mode: z.enum(SESSION_MODES),
    deliveryDays: empty('SESSION'),
    complexity: empty('SESSION'),
  }),
  z.strictObject({
    ...createBase,
    type: z.literal('DELIVERABLE'),
    deliveryDays,
    complexity: z.enum(COMPLEXITIES),
    durationMinutes: empty('DELIVERABLE'),
    level: empty('DELIVERABLE'),
    mode: empty('DELIVERABLE'),
  }),
]);
export type CreateServiceInput = z.infer<typeof createServiceSchema>;

/**
 * Only the fields to change. `type` never changes (SRV-05). Whether a session
 * or a deliverable field fits the service is checked against the stored type.
 */
export const updateServiceSchema = z.strictObject({
  categoryId: z.uuid().optional(),
  customCategoryName: customCategoryName.optional(),
  title: title.optional(),
  description: description.optional(),
  durationMinutes: durationMinutes.optional(),
  level: z.enum(SESSION_LEVELS).optional(),
  mode: z.enum(SESSION_MODES).optional(),
  deliveryDays: deliveryDays.optional(),
  complexity: z.enum(COMPLEXITIES).optional(),
  pricePoints: pricePoints.optional(),
  type: z
    .never({
      error: 'The type cannot be changed. Create a new service instead',
    })
    .optional(),
});
export type UpdateServiceInput = z.infer<typeof updateServiceSchema>;

export const serviceStatusSchema = z.strictObject({
  status: z.enum(SERVICE_STATUSES),
});
export type ServiceStatusInput = z.infer<typeof serviceStatusSchema>;

/** GET /services (SRS 8.2). An empty `q` means no text filter. */
export const searchServicesSchema = pageQuerySchema
  .extend({
    q: z
      .string()
      .trim()
      .max(100)
      .optional()
      .transform((value) => value || undefined),
    categoryId: z.uuid().optional(),
    type: z.enum(SERVICE_TYPES).optional(),
    level: z.enum(SESSION_LEVELS).optional(),
    complexity: z.enum(COMPLEXITIES).optional(),
    mode: z.enum(SESSION_MODES).optional(),
    minPrice: z.coerce.number().int().min(0).optional(),
    maxPrice: z.coerce.number().int().min(0).optional(),
    sort: z.enum(SEARCH_SORTS).default('rating'),
  })
  .refine(
    (query) =>
      query.minPrice === undefined ||
      query.maxPrice === undefined ||
      query.minPrice <= query.maxPrice,
    { path: ['maxPrice'], message: 'Must be at least minPrice' },
  );
export type SearchServicesQuery = z.infer<typeof searchServicesSchema>;

/** GET /me/services. */
export const myServicesSchema = pageQuerySchema.extend({
  status: z.enum(SERVICE_STATUSES).optional(),
});
export type MyServicesQuery = z.infer<typeof myServicesSchema>;

/** GET /admin/services (ADM-07): every status, any provider or category. */
export const adminServicesSchema = pageQuerySchema.extend({
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((value) => value || undefined),
  status: z.enum(SERVICE_STATUSES).optional(),
  categoryId: z.uuid().optional(),
  providerId: z.uuid().optional(),
});
export type AdminServicesQuery = z.infer<typeof adminServicesSchema>;

/** POST /admin/services/{id}/archive (OpenAPI ArchiveRequest). */
export const archiveServiceSchema = z.strictObject({
  reason: z.string().trim().min(5).max(300),
});
export type ArchiveServiceInput = z.infer<typeof archiveServiceSchema>;
