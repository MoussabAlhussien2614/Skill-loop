import { z } from 'zod';
import { phoneField } from '../common/fields.js';

/** Optional text that can be cleared: null or an empty string both clear it. */
const clearableText = (max: number) =>
    z
        .string()
        .trim()
        .max(max)
        .transform((value) => (value === '' ? null : value))
        .nullable()
        .optional();

/**
 * Send only what changes (PROF-01). The schema is strict, so anything else is refused:
 * the email can never change (AUTH-R6), and role, points and status can never be set here.
 */
export const updateMeSchema = z.strictObject({
    fullName: z.string().trim().min(3).max(100).optional(),
    phone: phoneField.optional(),
    bio: clearableText(500),
    city: clearableText(60),
    language: z.enum(['ar', 'en']).optional(),
});
export type UpdateMeInput = z.infer<typeof updateMeSchema>;

const linkName = z.string().trim().min(2).max(40);
const linkUrl = z
    .url()
    .max(500)
    .refine((value) => value.toLowerCase().startsWith('https://'), {
        error: 'Link must start with https://',
    });

export const createLinkSchema = z.strictObject({ name: linkName, url: linkUrl });
export type CreateLinkInput = z.infer<typeof createLinkSchema>;

/** Send only what changes. */
export const updateLinkSchema = z.strictObject({
    name: linkName.optional(),
    url: linkUrl.optional(),
});
export type UpdateLinkInput = z.infer<typeof updateLinkSchema>;

export const addProfileCategorySchema = z.strictObject({
  categoryId: z.uuid(),
  /** Only for the "Other" category (2 to 50 characters). */
  customName: z.string().trim().min(2).max(50).optional(),
});
export type AddProfileCategoryInput = z.infer<typeof addProfileCategorySchema>;