import { COMPLEXITIES, SESSION_LEVELS } from './pricing.constants.js';
import {
  isPriceAllowed,
  quote,
  round5,
  type PricingFactors,
  type PricingInput,
  type PricingSettings,
} from './pricing.js';

/** SRS 18 defaults (v1.3). */
const V13: PricingSettings = {
  levelMultipliers: { BEGINNER: 1.0, INTERMEDIATE: 1.25, EXPERT: 1.5 },
  complexityMultipliers: { SIMPLE: 1.0, MEDIUM: 1.3, COMPLEX: 1.6 },
  adjustPercent: 20,
};
const SESSION_DURATIONS = [60, 120];

/** SRS 6.4 (v1.3): every category starts with these values. */
const category: PricingFactors = {
  baseRate: 80,
  basePoints: 120,
  minPoints: 60,
  maxPoints: 500,
};

describe('quote: SRS 3.4 examples (v1.3)', () => {
  it.each<[string, PricingInput, number, number, number]>([
    [
      'English, 60 min, Beginner',
      { type: 'SESSION', durationMinutes: 60, level: 'BEGINNER' },
      80,
      64,
      96,
    ],
    [
      'English, 60 min, Intermediate',
      { type: 'SESSION', durationMinutes: 60, level: 'INTERMEDIATE' },
      100,
      80,
      120,
    ],
    [
      'Programming, 120 min, Expert',
      { type: 'SESSION', durationMinutes: 120, level: 'EXPERT' },
      240,
      192,
      288,
    ],
    [
      'Logo (Design), Simple',
      { type: 'DELIVERABLE', complexity: 'SIMPLE' },
      120,
      96,
      144,
    ],
    [
      'Logo (Design), Medium: 156 -> 155',
      { type: 'DELIVERABLE', complexity: 'MEDIUM' },
      155,
      124,
      186,
    ],
    [
      'Website page (Programming), Complex: 192 -> 190',
      { type: 'DELIVERABLE', complexity: 'COMPLEX' },
      190,
      152,
      228,
    ],
  ])(
    '%s -> %d, range %d-%d',
    (_label, input, suggested, minAllowed, maxAllowed) => {
      expect(quote(category, input, V13)).toEqual({
        suggested,
        minAllowed,
        maxAllowed,
        categoryMin: 60,
        categoryMax: 500,
      });
    },
  );
});

describe('round5', () => {
  it.each([
    [156, 155],
    [192, 190],
    [22.5, 25],
    [21, 20],
    [22.4, 20],
    [25, 25],
  ])('%d -> %d', (value, expected) => {
    expect(round5(value)).toBe(expected);
  });
});

describe('quote: uses the settings it is given', () => {
  it('follows a changed multiplier and percent', () => {
    const changed: PricingSettings = {
      ...V13,
      complexityMultipliers: { ...V13.complexityMultipliers, MEDIUM: 2 },
      adjustPercent: 10,
    };
    // 120 x 2 = 240, range ceil(216) - floor(264)
    expect(
      quote(category, { type: 'DELIVERABLE', complexity: 'MEDIUM' }, changed),
    ).toMatchObject({
      suggested: 240,
      minAllowed: 216,
      maxAllowed: 264,
    });
  });
});

describe('quote: clamping', () => {
  const narrow: PricingFactors = {
    baseRate: 20,
    basePoints: 40,
    minPoints: 30,
    maxPoints: 50,
  };

  it('raises a result below minPoints to minPoints', () => {
    // 1 x 20 x 1.0 = 20
    expect(
      quote(
        narrow,
        { type: 'SESSION', durationMinutes: 60, level: 'BEGINNER' },
        V13,
      ),
    ).toEqual({
      suggested: 30,
      minAllowed: 30, // ceil(24) is below the min
      maxAllowed: 36,
      categoryMin: 30,
      categoryMax: 50,
    });
  });

  it('lowers a result above maxPoints to maxPoints', () => {
    // 40 x 1.6 = 64 -> 65
    expect(
      quote(narrow, { type: 'DELIVERABLE', complexity: 'COMPLEX' }, V13),
    ).toEqual({
      suggested: 50,
      minAllowed: 40,
      maxAllowed: 50, // floor(60) is above the max
      categoryMin: 30,
      categoryMax: 50,
    });
  });
});

describe('quote: every input gives integers in order', () => {
  const inputs: PricingInput[] = [
    ...SESSION_DURATIONS.flatMap((durationMinutes) =>
      SESSION_LEVELS.map((level) => ({
        type: 'SESSION' as const,
        durationMinutes,
        level,
      })),
    ),
    ...COMPLEXITIES.map((complexity) => ({
      type: 'DELIVERABLE' as const,
      complexity,
    })),
  ];
  const categories: PricingFactors[] = [
    category,
    { baseRate: 95, basePoints: 210, minPoints: 60, maxPoints: 500 }, // admin raised a category
    { baseRate: 30, basePoints: 45, minPoints: 40, maxPoints: 120 }, // narrow limits
  ];

  it.each(categories)('category %o, with adjust 20% and 33%', (factors) => {
    for (const settings of [V13, { ...V13, adjustPercent: 33 }]) {
      for (const input of inputs) {
        const result = quote(factors, input, settings);
        for (const value of Object.values(result))
          expect(Number.isInteger(value)).toBe(true);
        expect(result.minAllowed).toBeGreaterThanOrEqual(factors.minPoints);
        expect(result.minAllowed).toBeLessThanOrEqual(result.suggested);
        expect(result.suggested).toBeLessThanOrEqual(result.maxAllowed);
        expect(result.maxAllowed).toBeLessThanOrEqual(factors.maxPoints);
      }
    }
  });
});

describe('isPriceAllowed', () => {
  const range = quote(
    category,
    { type: 'SESSION', durationMinutes: 60, level: 'INTERMEDIATE' },
    V13,
  ); // 80-120

  it('accepts both edges', () => {
    expect(isPriceAllowed(80, range)).toBe(true);
    expect(isPriceAllowed(120, range)).toBe(true);
  });

  it('rejects just outside them', () => {
    expect(isPriceAllowed(79, range)).toBe(false);
    expect(isPriceAllowed(121, range)).toBe(false);
  });

  it('rejects a non-integer price inside the range', () => {
    expect(isPriceAllowed(100.5, range)).toBe(false);
  });
});
