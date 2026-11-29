import type { Complexity, SessionLevel } from '../pricing/pricing.constants.js';

/**
 * Every configurable value from SRS section 18, with its type. Keys are the
 * SRS names, so the future `settings` table can store them unchanged.
 */
export interface Settings {
  welcome_points: number;
  'gifts.first_service_points': number;
  'gifts.verified_badge_points': number;
  'pricing.level_multiplier': Record<SessionLevel, number>;
  'pricing.complexity_multiplier': Record<Complexity, number>;
  'pricing.provider_adjust_percent': number;
  'services.session_durations': number[];
  'badge.reapply_days': number;
  'badge.max_links': number;
  'payments.pending_expiry_minutes': number;
  /** Purchases (PAID + PENDING) per member in any 24 hours (PAY-12). */
  'payments.max_per_day': number;
  'booking.pending_expiry_hours': number;
  'booking.auto_complete_hours': number;
  'booking.max_change_requests': number;
  'booking.change_redelivery_days': number;
  'booking.receiver_free_cancel_hours': number;
  'booking.reminder_hours_before': number;
  'dispute.max_images': number;
  'dispute.provider_response_hours': number;
  'review.window_days': number;
  'matching.balanced_percent': number;
  'limits.max_active_services': number;
  'limits.max_skills_per_kind': number;
  'limits.max_links': number;
  'upload.max_image_mb': number;
  'auth.access_token_minutes': number;
  'auth.refresh_token_days': number;
  'auth.verify_email_hours': number;
  'auth.reset_password_minutes': number;
}

export type SettingKey = keyof Settings;

/** SRS 18 defaults (v1.3.1). */
export const SETTINGS_DEFAULTS: Readonly<Settings> = Object.freeze({
  welcome_points: 150,
  'gifts.first_service_points': 80,
  'gifts.verified_badge_points': 100,
  'pricing.level_multiplier': {
    BEGINNER: 1.0,
    INTERMEDIATE: 1.25,
    EXPERT: 1.5,
  },
  'pricing.complexity_multiplier': { SIMPLE: 1.0, MEDIUM: 1.3, COMPLEX: 1.6 },
  'pricing.provider_adjust_percent': 20,
  'services.session_durations': [60, 120],
  'badge.reapply_days': 7,
  'badge.max_links': 5,
  'payments.pending_expiry_minutes': 60,
  'payments.max_per_day': 5,
  'booking.pending_expiry_hours': 48,
  'booking.auto_complete_hours': 72,
  'booking.max_change_requests': 2,
  'booking.change_redelivery_days': 3,
  'booking.receiver_free_cancel_hours': 24,
  'booking.reminder_hours_before': 24,
  'dispute.max_images': 5,
  'dispute.provider_response_hours': 48,
  'review.window_days': 14,
  'matching.balanced_percent': 20,
  'limits.max_active_services': 10,
  'limits.max_skills_per_kind': 10,
  'limits.max_links': 10,
  'upload.max_image_mb': 5,
  'auth.access_token_minutes': 15,
  'auth.refresh_token_days': 30,
  'auth.verify_email_hours': 24,
  'auth.reset_password_minutes': 60,
});
