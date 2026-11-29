/**
 * Global pricing factors (SRS 3.2). They are the same for every category and
 * will move to the `settings` table later; until then this is the one place
 * they live.
 */

export const SERVICE_TYPES = ['SESSION', 'DELIVERABLE'] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const SESSION_DURATIONS = [30, 60, 90, 120] as const;
export type SessionDuration = (typeof SESSION_DURATIONS)[number];

export const SESSION_LEVELS = ['BEGINNER', 'INTERMEDIATE', 'EXPERT'] as const;
export type SessionLevel = (typeof SESSION_LEVELS)[number];

export const COMPLEXITIES = ['SIMPLE', 'MEDIUM', 'COMPLEX'] as const;
export type Complexity = (typeof COMPLEXITIES)[number];

/** The provider's level in the skill. Used for sessions. */
export const LEVEL_MULTIPLIERS: Readonly<Record<SessionLevel, number>> = {
  BEGINNER: 1.0,
  INTERMEDIATE: 1.25,
  EXPERT: 1.5,
};

/** The size and difficulty of the work. Used for deliverables. */
export const COMPLEXITY_MULTIPLIERS: Readonly<Record<Complexity, number>> = {
  SIMPLE: 1.0,
  MEDIUM: 1.5,
  COMPLEX: 2.5,
};

/** How far the provider may move the suggested price, either way (SRS 3.4). */
export const PRICE_ADJUSTMENT_PERCENT = 20;
