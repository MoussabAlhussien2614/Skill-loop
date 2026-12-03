/**
 * The pricing vocabulary (SRS 3.2). The numbers (multipliers, the ±%, the
 * session durations) are settings, read through SettingsService, so the admin
 * can change them (SRS 18).
 */

export const SERVICE_TYPES = ['SESSION', 'DELIVERABLE'] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const SESSION_LEVELS = ['BEGINNER', 'INTERMEDIATE', 'EXPERT'] as const;
export type SessionLevel = (typeof SESSION_LEVELS)[number];

export const COMPLEXITIES = ['SIMPLE', 'MEDIUM', 'COMPLEX'] as const;
export type Complexity = (typeof COMPLEXITIES)[number];

/** The setting keys pricing reads (SRS 18). */
export const PRICING_SETTINGS = {
  levelMultiplier: 'pricing.level_multiplier',
  complexityMultiplier: 'pricing.complexity_multiplier',
  adjustPercent: 'pricing.provider_adjust_percent',
  sessionDurations: 'services.session_durations',
} as const;
