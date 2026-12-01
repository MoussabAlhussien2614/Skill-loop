import { z } from 'zod';

/*
 * The SRS 18 settings as the contract types them (OpenAPI `Settings`,
 * `SettingsUpdate`, v1.4.2), in the contract's order. One table, used twice:
 * PATCH /admin/settings validates the keys sent, and GET checks the stored
 * values (a stored value that fails is a configuration bug: 500).
 *
 * Two limits beyond the contract's types (approved 2026-12-01):
 * `services.session_durations` can't be empty (every price quote needs one),
 * and multipliers must be above 0.
 */

const int = (min: number, max?: number) => {
  const base = z.number().int().min(min);
  return max === undefined ? base : base.max(max);
};
const multiplier = z.number().positive();

export const SETTINGS_SHAPE = {
  welcome_points: int(0),
  'gifts.first_service_points': int(0),
  'gifts.verified_badge_points': int(0),
  'pricing.level_multiplier': z.strictObject({
    BEGINNER: multiplier,
    INTERMEDIATE: multiplier,
    EXPERT: multiplier,
  }),
  'pricing.complexity_multiplier': z.strictObject({
    SIMPLE: multiplier,
    MEDIUM: multiplier,
    COMPLEX: multiplier,
  }),
  'pricing.provider_adjust_percent': int(0, 100),
  'services.session_durations': z
    .array(int(1))
    .min(1, 'At least one session length is needed'),
  'badge.reapply_days': int(0),
  'badge.max_links': int(1),
  'payments.pending_expiry_minutes': int(1),
  'payments.max_per_day': int(1),
  'matching.balanced_percent': int(0, 100),
  'booking.pending_expiry_hours': int(1),
  'booking.auto_complete_hours': int(1),
  'booking.max_change_requests': int(0),
  'booking.change_redelivery_days': int(1),
  'booking.receiver_free_cancel_hours': int(0),
  'booking.reminder_hours_before': int(1),
  'dispute.max_images': int(0),
  'dispute.provider_response_hours': int(1),
  'review.window_days': int(1),
  'limits.max_active_services': int(1),
  'limits.max_skills_per_kind': int(1),
  'limits.max_links': int(1),
  'upload.max_image_mb': int(1),
  'auth.access_token_minutes': int(1),
  'auth.refresh_token_days': int(1),
  'auth.verify_email_hours': int(1),
  'auth.reset_password_minutes': int(1),
};

export type SettingKey = keyof typeof SETTINGS_SHAPE;
export const SETTING_KEYS = Object.keys(SETTINGS_SHAPE) as SettingKey[];

/** OpenAPI `Settings`: every key, as stored. */
export const settingsSchema = z.strictObject(SETTINGS_SHAPE);
export type SettingsResponse = z.infer<typeof settingsSchema>;

/**
 * OpenAPI `SettingsUpdate`: only the keys to change. An unknown key is a 400
 * that names it (`details[].field`), not a nameless "unrecognized keys".
 */
export const settingsUpdateSchema = z
  .object(SETTINGS_SHAPE)
  .partial()
  // Not z.never(): Zod treats that like strict mode (one nameless issue).
  .catchall(z.unknown().refine(() => false, 'Unknown setting'));
export type SettingsUpdateInput = z.infer<typeof settingsUpdateSchema>;
