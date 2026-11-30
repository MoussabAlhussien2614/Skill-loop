/**
 * The points formulas from SRS 3.3 and 3.4. Pure functions: no Nest, no
 * database, so the services module can reuse them when it validates a price.
 * The global factors come in as an argument (they are settings, SRS 18).
 */
import type { Complexity, SessionLevel } from './pricing.constants.js';

/** The category columns the formulas need (a `Category` entity fits). */
export interface PricingFactors {
  baseRate: number;
  basePoints: number;
  minPoints: number;
  maxPoints: number;
}

/** The global factors, the same for every category (SRS 3.2, settings `pricing.*`). */
export interface PricingSettings {
  levelMultipliers: Record<SessionLevel, number>;
  complexityMultipliers: Record<Complexity, number>;
  /** How far the provider may move the suggested price, either way (SRS 3.4). */
  adjustPercent: number;
}

export type PricingInput =
  | { type: 'SESSION'; durationMinutes: number; level: SessionLevel }
  | { type: 'DELIVERABLE'; complexity: Complexity };

/** The OpenAPI `PriceQuote` schema. Every value is an integer. */
export interface PriceQuote {
  suggested: number;
  minAllowed: number;
  maxAllowed: number;
  categoryMin: number;
  categoryMax: number;
}

/** Rounds to the nearest multiple of 5 (156 -> 155, 192 -> 190, 22.5 -> 25). */
export function round5(value: number): number {
  return Math.round(value / 5) * 5;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function quote(
  category: PricingFactors,
  input: PricingInput,
  settings: PricingSettings,
): PriceQuote {
  const raw =
    input.type === 'SESSION'
      ? // (minutes / 60) x rate x level, divided last so the multiplication stays exact
        (input.durationMinutes *
          category.baseRate *
          settings.levelMultipliers[input.level]) /
        60
      : category.basePoints * settings.complexityMultipliers[input.complexity];

  const suggested = clamp(round5(raw), category.minPoints, category.maxPoints);

  // ceil(suggested x 0.8) and floor(suggested x 1.2), computed as integer
  // multiplication then one division, so ceil/floor never see a float like
  // 12.000000000000002 whatever limits the admin sets.
  const lowest = Math.ceil((suggested * (100 - settings.adjustPercent)) / 100);
  const highest = Math.floor(
    (suggested * (100 + settings.adjustPercent)) / 100,
  );

  return {
    suggested,
    minAllowed: Math.max(lowest, category.minPoints),
    maxAllowed: Math.min(highest, category.maxPoints),
    categoryMin: category.minPoints,
    categoryMax: category.maxPoints,
  };
}

/** False means PRICE_OUT_OF_RANGE (SRV-R2). Points are always integers (WAL-R1). */
export function isPriceAllowed(price: number, priceQuote: PriceQuote): boolean {
  return (
    Number.isInteger(price) &&
    price >= priceQuote.minAllowed &&
    price <= priceQuote.maxAllowed
  );
}
