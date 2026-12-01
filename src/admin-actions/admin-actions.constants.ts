/** `admin_actions.action` values (ADM-11). One per admin write. */
export type AdminActionName =
  | 'CATEGORY_CREATED'
  | 'CATEGORY_UPDATED'
  | 'SUGGESTION_APPROVED'
  | 'SUGGESTION_MERGED'
  | 'SUGGESTION_REJECTED'
  | 'SERVICE_ARCHIVED'
  | 'SETTINGS_UPDATED'
  | 'DISPUTE_RESOLVED'
  | 'REVIEW_HIDDEN'
  | 'REVIEW_UNHIDDEN'
  | 'BADGE_APPROVED'
  | 'BADGE_REJECTED'
  | 'BADGE_REMOVED'
  | 'POINT_PACKAGE_CREATED'
  | 'POINT_PACKAGE_UPDATED'
  | 'USER_SUSPENDED'
  | 'USER_UNSUSPENDED'
  | 'POINTS_ADJUSTED';

/** `admin_actions.target_type` values: the kind of item the action is about. */
export type AdminActionTarget =
  | 'category'
  | 'category_suggestion'
  | 'service'
  | 'settings'
  | 'dispute'
  | 'review'
  | 'verification_request'
  | 'point_package'
  | 'user';

/** `{ field: { before, after } }` for each field whose value changed. */
export type FieldChanges = Record<string, { before: unknown; after: unknown }>;

/**
 * The fields of `changes` whose value differs from `current`, with both
 * values. Compares by JSON, so objects and lists (settings) work too.
 */
export function changedFields(
  current: Record<string, unknown>,
  changes: Record<string, unknown>,
): FieldChanges {
  const result: FieldChanges = {};
  for (const [field, after] of Object.entries(changes)) {
    if (after === undefined) continue;
    const before = current[field];
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      result[field] = { before: before ?? null, after };
    }
  }
  return result;
}
