/**
 * The services vocabulary (SRS 7.2, 7.3). `SERVICE_TYPES`, `SESSION_LEVELS`
 * and `COMPLEXITIES` live in pricing.constants.ts and are reused from there.
 */

export const SESSION_MODES = ['ONLINE', 'IN_PERSON', 'BOTH'] as const;
export type SessionMode = (typeof SESSION_MODES)[number];

export const SERVICE_STATUSES = ['ACTIVE', 'PAUSED', 'ARCHIVED'] as const;
export type ServiceStatus = (typeof SERVICE_STATUSES)[number];

/** Status changes the owner may make (SRS 7.3). ARCHIVED is final. */
export const ALLOWED_STATUS_CHANGES: Record<
  ServiceStatus,
  readonly ServiceStatus[]
> = {
  ACTIVE: ['PAUSED', 'ARCHIVED'],
  PAUSED: ['ACTIVE', 'ARCHIVED'],
  ARCHIVED: [],
};

/** SRS 18: most ACTIVE services per member (SRV-10). */
export const MAX_ACTIVE_SERVICES_SETTING = 'limits.max_active_services';

/** SRS 8.2 `sort`. */
export const SEARCH_SORTS = [
  'rating',
  'newest',
  'price_asc',
  'price_desc',
] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number];
