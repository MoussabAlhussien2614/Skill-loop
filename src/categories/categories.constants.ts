/**
 * Category icon keys (SRS 6.2, OpenAPI CategoryIcon, v1.4.2). The frontend
 * shows the matching icon from the design, so a new key needs a new icon in
 * the design first. Image URLs are not allowed.
 */
export const CATEGORY_ICONS = [
  'design',
  'programming',
  'languages',
  'music',
  'cooking',
  'business',
  'digital-marketing',
  'voice-over',
  'ai-services',
  'general',
] as const;
export type CategoryIcon = (typeof CATEGORY_ICONS)[number];

/** Used when no icon is sent, and by the "Other" category. */
export const DEFAULT_CATEGORY_ICON: CategoryIcon = 'general';

/**
 * Slug (SRS 6.2): 2-50 characters, lowercase letters, digits and single "-"
 * between them (e.g. `digital-marketing`). Unique, never changes after creation.
 */
export const CATEGORY_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const CATEGORY_SLUG_MIN = 2;
export const CATEGORY_SLUG_MAX = 50;
