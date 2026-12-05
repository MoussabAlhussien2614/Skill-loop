import {
  SETTING_KEYS,
  settingsSchema,
  settingsUpdateSchema,
} from './settings.schemas.js';

/** SRS 18 defaults: what the migrations seed. */
const DEFAULTS = {
  welcome_points: 150,
  'gifts.first_service_points': 80,
  'gifts.verified_badge_points': 100,
  'pricing.level_multiplier': { BEGINNER: 1, INTERMEDIATE: 1.25, EXPERT: 1.5 },
  'pricing.complexity_multiplier': { SIMPLE: 1, MEDIUM: 1.3, COMPLEX: 1.6 },
  'pricing.provider_adjust_percent': 20,
  'services.session_durations': [60, 120],
  'badge.reapply_days': 7,
  'badge.max_links': 5,
  'payments.pending_expiry_minutes': 60,
  'payments.max_per_day': 5,
  'matching.balanced_percent': 20,
  'booking.pending_expiry_hours': 48,
  'booking.auto_complete_hours': 72,
  'booking.max_change_requests': 2,
  'booking.change_redelivery_days': 3,
  'booking.receiver_free_cancel_hours': 24,
  'booking.reminder_hours_before': 24,
  'dispute.max_images': 5,
  'dispute.provider_response_hours': 48,
  'review.window_days': 14,
  'limits.max_active_services': 10,
  'limits.max_profile_categories': 10,
  'limits.max_links': 10,
  'upload.max_image_mb': 5,
  'auth.access_token_minutes': 15,
  'auth.refresh_token_days': 30,
  'auth.verify_email_hours': 24,
  'auth.reset_password_minutes': 60,
  'notifications.retention_days': 90,
  'notifications.max_per_user': 200,
};

describe('settingsSchema (OpenAPI Settings, SRS 18)', () => {
  it('has the 31 contract keys and accepts the defaults', () => {
    expect(SETTING_KEYS).toHaveLength(31);
    expect(settingsSchema.parse(DEFAULTS)).toEqual(DEFAULTS);
  });

  it('refuses a missing key', () => {
    const { welcome_points: _w, ...rest } = DEFAULTS;
    expect(settingsSchema.safeParse(rest).success).toBe(false);
  });
});

describe('settingsUpdateSchema (OpenAPI SettingsUpdate)', () => {
  const ok = (body: unknown) => settingsUpdateSchema.safeParse(body).success;

  it('accepts only some keys, or none', () => {
    expect(ok({ welcome_points: 200 })).toBe(true);
    expect(ok({ 'services.session_durations': [30, 60, 90] })).toBe(true);
    expect(ok({})).toBe(true);
  });

  it.each([
    ['an unknown key', { 'welcome.points': 1 }],
    ['a negative gift', { welcome_points: -1 }],
    ['a decimal integer', { 'booking.pending_expiry_hours': 1.5 }],
    ['a string number', { 'review.window_days': '14' }],
    ['a percent over 100', { 'pricing.provider_adjust_percent': 101 }],
    ['a zero where min is 1', { 'payments.max_per_day': 0 }],
    ['an empty durations list', { 'services.session_durations': [] }],
    ['a zero duration', { 'services.session_durations': [0, 60] }],
    [
      'a multiplier missing a level',
      { 'pricing.level_multiplier': { BEGINNER: 1, INTERMEDIATE: 1.2 } },
    ],
    [
      'a zero multiplier',
      {
        'pricing.complexity_multiplier': {
          SIMPLE: 0,
          MEDIUM: 1.3,
          COMPLEX: 1.6,
        },
      },
    ],
    [
      'an extra multiplier key',
      {
        'pricing.level_multiplier': {
          BEGINNER: 1,
          INTERMEDIATE: 1.25,
          EXPERT: 1.5,
          MASTER: 2,
        },
      },
    ],
  ])('refuses %s', (_label, body) => {
    expect(ok(body)).toBe(false);
  });

  it('allows 0 where the contract allows it', () => {
    expect(
      ok({
        welcome_points: 0,
        'badge.reapply_days': 0,
        'booking.max_change_requests': 0,
        'dispute.max_images': 0,
        'matching.balanced_percent': 0,
      }),
    ).toBe(true);
  });
});
