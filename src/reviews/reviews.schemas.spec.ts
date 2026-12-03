import {
  createReviewSchema,
  reviewVisibilitySchema,
} from './reviews.schemas.js';

describe('createReviewSchema (REV-02)', () => {
  it('accepts 1-5 stars and an optional comment, trimmed; empty means none', () => {
    expect(createReviewSchema.parse({ rating: 5 })).toEqual({
      rating: 5,
      comment: null,
    });
    expect(
      createReviewSchema.parse({ rating: 1, comment: '  Very patient.  ' }),
    ).toEqual({ rating: 1, comment: 'Very patient.' });
    expect(createReviewSchema.parse({ rating: 3, comment: '   ' })).toEqual({
      rating: 3,
      comment: null,
    });
    expect(
      createReviewSchema.parse({ rating: 4, comment: 'x'.repeat(500) }).comment,
    ).toHaveLength(500);
  });

  it.each([
    [{}],
    [{ rating: 0 }],
    [{ rating: 6 }],
    [{ rating: 4.5 }],
    [{ rating: '5' }],
    [{ rating: 5, comment: 'x'.repeat(501) }],
    [{ rating: 5, revieweeId: 'someone-else' }], // never from the body
  ])('rejects %j', (body) => {
    expect(createReviewSchema.safeParse(body).success).toBe(false);
  });
});

describe('reviewVisibilitySchema (REV-04)', () => {
  it('needs a boolean isHidden and nothing else', () => {
    expect(reviewVisibilitySchema.parse({ isHidden: true })).toEqual({
      isHidden: true,
    });
    expect(reviewVisibilitySchema.safeParse({}).success).toBe(false);
    expect(reviewVisibilitySchema.safeParse({ isHidden: 'yes' }).success).toBe(
      false,
    );
    expect(
      reviewVisibilitySchema.safeParse({ isHidden: true, rating: 1 }).success,
    ).toBe(false);
  });
});
