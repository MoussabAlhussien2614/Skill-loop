import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';
import { SUGGESTION_STATUSES } from './category-suggestion.entity.js';
import {
  CATEGORY_ICONS,
  CATEGORY_SLUG_MAX,
  CATEGORY_SLUG_MIN,
  CATEGORY_SLUG_PATTERN,
  DEFAULT_CATEGORY_ICON,
} from './categories.constants.js';

/*
 * Category request bodies (OpenAPI v1.4.2: CategoryCreate, CategoryUpdate,
 * ApproveSuggestionRequest, MergeSuggestionRequest) for the admin routes
 * (SRS 14.2). The slug is set once, on create or approve, and never again.
 */

export const categorySlugSchema = z
  .string()
  .min(CATEGORY_SLUG_MIN)
  .max(CATEGORY_SLUG_MAX)
  .regex(
    CATEGORY_SLUG_PATTERN,
    'Use lowercase letters, digits and single dashes between them, like digital-marketing',
  );

/** One of the 10 keys of the design; `general` when not sent. */
export const categoryIconSchema = z
  .enum(CATEGORY_ICONS)
  .default(DEFAULT_CATEGORY_ICON);

const name = z.string().trim().min(2).max(50);
const points = z.number().int().min(1);

const pricing = {
  baseRate: points,
  basePoints: points,
  minPoints: points,
  maxPoints: points,
};

const maxNotBelowMin = (value: { minPoints?: number; maxPoints?: number }) =>
  value.minPoints === undefined ||
  value.maxPoints === undefined ||
  value.maxPoints >= value.minPoints;
const maxNotBelowMinError = {
  message: 'Must be at least minPoints',
  path: ['maxPoints'],
};

/** POST /admin/categories (OpenAPI CategoryCreate). */
export const createCategorySchema = z
  .strictObject({
    nameAr: name,
    nameEn: name,
    slug: categorySlugSchema,
    icon: categoryIconSchema,
    ...pricing,
    isActive: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
  })
  .refine(maxNotBelowMin, maxNotBelowMinError);
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;

/** POST /admin/category-suggestions/{id}/approve (OpenAPI ApproveSuggestionRequest). */
export const approveSuggestionSchema = z
  .strictObject({
    nameAr: name,
    nameEn: name,
    slug: categorySlugSchema,
    icon: categoryIconSchema,
    ...pricing,
  })
  .refine(maxNotBelowMin, maxNotBelowMinError);
export type ApproveSuggestionInput = z.infer<typeof approveSuggestionSchema>;

/**
 * PATCH /admin/categories/{id} (OpenAPI CategoryUpdate): only the fields to
 * change. `slug` is refused with a clear message, because links depend on it.
 * ("Other" can't be deactivated: a service rule, it needs the stored row.)
 */
export const updateCategorySchema = z
  .strictObject({
    nameAr: name.optional(),
    nameEn: name.optional(),
    icon: z.enum(CATEGORY_ICONS).optional(),
    baseRate: points.optional(),
    basePoints: points.optional(),
    minPoints: points.optional(),
    maxPoints: points.optional(),
    isActive: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
    slug: z
      .never({ error: 'The slug cannot be changed after creation' })
      .optional(),
  })
  .refine(maxNotBelowMin, maxNotBelowMinError);
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;

/** POST /admin/category-suggestions/{id}/merge (OpenAPI MergeSuggestionRequest). */
export const mergeSuggestionSchema = z.strictObject({ categoryId: z.uuid() });
export type MergeSuggestionInput = z.infer<typeof mergeSuggestionSchema>;

/** GET /admin/category-suggestions: `status` (default PENDING) + page. */
export const adminSuggestionsQuerySchema = pageQuerySchema.extend({
  status: z.enum(SUGGESTION_STATUSES).default('PENDING'),
});
export type AdminSuggestionsQuery = z.infer<typeof adminSuggestionsQuerySchema>;
