import { changedFields } from './admin-actions.constants.js';

describe('changedFields', () => {
  it('keeps only the fields whose value changed, with both values', () => {
    expect(
      changedFields(
        { nameEn: 'Design', icon: 'design', sortOrder: 1 },
        { nameEn: 'Design', icon: 'music', sortOrder: 2 },
      ),
    ).toEqual({
      icon: { before: 'design', after: 'music' },
      sortOrder: { before: 1, after: 2 },
    });
  });

  it('compares objects and lists by value (settings)', () => {
    expect(
      changedFields(
        {
          durations: [60, 120],
          multiplier: { SIMPLE: 1, MEDIUM: 1.3 },
        },
        {
          durations: [60, 120],
          multiplier: { SIMPLE: 1, MEDIUM: 1.4 },
        },
      ),
    ).toEqual({
      multiplier: {
        before: { SIMPLE: 1, MEDIUM: 1.3 },
        after: { SIMPLE: 1, MEDIUM: 1.4 },
      },
    });
  });

  it('skips undefined values and reports a missing before as null', () => {
    expect(changedFields({}, { a: undefined, b: 5 })).toEqual({
      b: { before: null, after: 5 },
    });
  });
});
