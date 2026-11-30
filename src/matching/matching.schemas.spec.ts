import { matchesQuerySchema } from './matching.schemas.js';

const CATEGORY = '5e0c7a10-0000-4000-8000-000000000001';

describe('matchesQuerySchema (SRS 8.3 step 1)', () => {
  it('needs wantCategoryId; keyword is optional and trimmed; page defaults apply', () => {
    expect(matchesQuerySchema.parse({ wantCategoryId: CATEGORY })).toEqual({
      wantCategoryId: CATEGORY,
      page: 1,
      pageSize: 20,
    });
    expect(
      matchesQuerySchema.parse({
        wantCategoryId: CATEGORY,
        keyword: '  English ',
        page: '2',
        pageSize: '50',
      }),
    ).toEqual({
      wantCategoryId: CATEGORY,
      keyword: 'English',
      page: 2,
      pageSize: 50,
    });
    expect(
      matchesQuerySchema.parse({ wantCategoryId: CATEGORY, keyword: 'ab' })
        .keyword,
    ).toBe('ab');
    expect(
      matchesQuerySchema.parse({
        wantCategoryId: CATEGORY,
        keyword: 'x'.repeat(50),
      }).keyword,
    ).toHaveLength(50);
  });

  it.each([
    ['no wantCategoryId', {}],
    ['a bad uuid', { wantCategoryId: 'languages' }],
    ['a 1-character keyword', { wantCategoryId: CATEGORY, keyword: 'a' }],
    ['a keyword of spaces', { wantCategoryId: CATEGORY, keyword: '   ' }],
    [
      'a 51-character keyword',
      { wantCategoryId: CATEGORY, keyword: 'x'.repeat(51) },
    ],
    ['pageSize 51', { wantCategoryId: CATEGORY, pageSize: '51' }],
    ['page 0', { wantCategoryId: CATEGORY, page: '0' }],
  ])('rejects %s', (_label, query) => {
    expect(matchesQuerySchema.safeParse(query).success).toBe(false);
  });
});
