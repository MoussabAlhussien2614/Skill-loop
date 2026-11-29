import {
  COMPLEXITIES,
  SESSION_DURATIONS,
  SESSION_LEVELS,
} from './pricing.constants.js';
import {
  isPriceAllowed,
  quote,
  round5,
  type PricingFactors,
} from './pricing.js';

// Initial values from SRS 6.4.
const languages: PricingFactors = {
  baseRate: 20,
  basePoints: 40,
  minPoints: 10,
  maxPoints: 200,
};
const programming: PricingFactors = {
  baseRate: 30,
  basePoints: 100,
  minPoints: 15,
  maxPoints: 400,
};
const design: PricingFactors = {
  baseRate: 25,
  basePoints: 60,
  minPoints: 15,
  maxPoints: 400,
};
const translation: PricingFactors = {
  baseRate: 20,
  basePoints: 15,
  minPoints: 10,
  maxPoints: 300,
};

describe('quote: SRS 3.4 examples', () => {
  it('English, 60 min, Intermediate -> 25, range 20-30', () => {
    expect(
      quote(languages, {
        type: 'SESSION',
        durationMinutes: 60,
        level: 'INTERMEDIATE',
      }),
    ).toEqual({
      suggested: 25,
      minAllowed: 20,
      maxAllowed: 30,
      categoryMin: 10,
      categoryMax: 200,
    });
  });

  it('English, 30 min, Beginner -> 10, range 10-12 (the category min)', () => {
    expect(
      quote(languages, {
        type: 'SESSION',
        durationMinutes: 30,
        level: 'BEGINNER',
      }),
    ).toEqual({
      suggested: 10,
      minAllowed: 10,
      maxAllowed: 12,
      categoryMin: 10,
      categoryMax: 200,
    });
  });

  it('Programming, 120 min, Expert -> 90, range 72-108', () => {
    expect(
      quote(programming, {
        type: 'SESSION',
        durationMinutes: 120,
        level: 'EXPERT',
      }),
    ).toMatchObject({
      suggested: 90,
      minAllowed: 72,
      maxAllowed: 108,
    });
  });

  it('Logo (Design), Medium -> 90, range 72-108', () => {
    expect(
      quote(design, { type: 'DELIVERABLE', complexity: 'MEDIUM' }),
    ).toMatchObject({
      suggested: 90,
      minAllowed: 72,
      maxAllowed: 108,
    });
  });
});

describe('round5', () => {
  it.each([
    [22.5, 25],
    [21, 20],
    [22.4, 20],
    [25, 25],
  ])('%d -> %d', (value, expected) => {
    expect(round5(value)).toBe(expected);
  });

  it('rounds the formula result: Design, 90 min, Intermediate = 46.875 -> 45', () => {
    expect(
      quote(design, {
        type: 'SESSION',
        durationMinutes: 90,
        level: 'INTERMEDIATE',
      }).suggested,
    ).toBe(45);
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
    // 0.5 x 20 x 1.0 = 10
    expect(
      quote(narrow, {
        type: 'SESSION',
        durationMinutes: 30,
        level: 'BEGINNER',
      }),
    ).toEqual({
      suggested: 30,
      minAllowed: 30, // ceil(24) is below the min
      maxAllowed: 36,
      categoryMin: 30,
      categoryMax: 50,
    });
  });

  it('lowers a result above maxPoints to maxPoints', () => {
    // 40 x 2.5 = 100
    expect(
      quote(narrow, { type: 'DELIVERABLE', complexity: 'COMPLEX' }),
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
  const inputs = [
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

  it.each([languages, programming, design, translation])(
    'category %o',
    (category) => {
      for (const input of inputs) {
        const result = quote(category, input);
        for (const value of Object.values(result))
          expect(Number.isInteger(value)).toBe(true);
        expect(result.minAllowed).toBeGreaterThanOrEqual(category.minPoints);
        expect(result.minAllowed).toBeLessThanOrEqual(result.suggested);
        expect(result.suggested).toBeLessThanOrEqual(result.maxAllowed);
        expect(result.maxAllowed).toBeLessThanOrEqual(category.maxPoints);
      }
    },
  );
});

describe('isPriceAllowed', () => {
  const range = quote(languages, {
    type: 'SESSION',
    durationMinutes: 60,
    level: 'INTERMEDIATE',
  }); // 20-30

  it('accepts both edges', () => {
    expect(isPriceAllowed(20, range)).toBe(true);
    expect(isPriceAllowed(30, range)).toBe(true);
  });

  it('rejects just outside them', () => {
    expect(isPriceAllowed(19, range)).toBe(false);
    expect(isPriceAllowed(31, range)).toBe(false);
  });

  it('rejects a non-integer price inside the range', () => {
    expect(isPriceAllowed(25.5, range)).toBe(false);
  });
});
