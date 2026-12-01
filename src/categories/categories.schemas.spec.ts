import { CATEGORY_ICONS } from './categories.constants.js';
import {
  approveSuggestionSchema,
  categoryIconSchema,
  categorySlugSchema,
  createCategorySchema,
  updateCategorySchema,
} from './categories.schemas.js';

const VALID = {
  nameAr: 'التصميم',
  nameEn: 'Design',
  slug: 'design',
  baseRate: 80,
  basePoints: 120,
  minPoints: 60,
  maxPoints: 500,
};

describe('categorySlugSchema (SRS 6.2)', () => {
  it.each([
    'design',
    'digital-marketing',
    'ai-services',
    'web3',
    'a1-b2-c3',
    'x'.repeat(50),
  ])('accepts %s', (slug) => {
    expect(categorySlugSchema.safeParse(slug).success).toBe(true);
  });

  it.each([
    ['one character', 'a'],
    ['51 characters', 'x'.repeat(51)],
    ['capitals', 'Design'],
    ['a space', 'voice over'],
    ['an underscore', 'voice_over'],
    ['a leading dash', '-design'],
    ['a trailing dash', 'design-'],
    ['a double dash', 'voice--over'],
    ['Arabic letters', 'تصميم'],
    ['a path', '../design'],
  ])('refuses %s', (_label, slug) => {
    expect(categorySlugSchema.safeParse(slug).success).toBe(false);
  });
});

describe('categoryIconSchema (SRS 6.2)', () => {
  it('accepts exactly the 10 keys, and defaults to general', () => {
    expect(CATEGORY_ICONS).toHaveLength(10);
    for (const icon of CATEGORY_ICONS) {
      expect(categoryIconSchema.parse(icon)).toBe(icon);
    }
    expect(categoryIconSchema.parse(undefined)).toBe('general');
  });

  it.each([
    'Design',
    'translation',
    'https://cdn.example.com/icon.png',
    '',
    null,
  ])('refuses %j (no image URLs, no free text)', (icon) => {
    expect(categoryIconSchema.safeParse(icon).success).toBe(false);
  });
});

describe('createCategorySchema / approveSuggestionSchema', () => {
  it('needs a valid slug, defaults the icon, trims names', () => {
    expect(
      createCategorySchema.parse({ ...VALID, nameEn: '  Design ' }),
    ).toMatchObject({ nameEn: 'Design', slug: 'design', icon: 'general' });
    expect(approveSuggestionSchema.parse(VALID).icon).toBe('general');

    const { slug: _slug, ...noSlug } = VALID;
    for (const schema of [createCategorySchema, approveSuggestionSchema]) {
      expect(schema.safeParse(noSlug).success).toBe(false);
      expect(schema.safeParse({ ...VALID, slug: 'Bad Slug' }).success).toBe(
        false,
      );
      expect(schema.safeParse({ ...VALID, icon: 'rocket' }).success).toBe(
        false,
      );
    }
  });

  it('maxPoints must be at least minPoints', () => {
    const result = createCategorySchema.safeParse({
      ...VALID,
      minPoints: 100,
      maxPoints: 99,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(['maxPoints']);
  });
});

describe('updateCategorySchema (CategoryUpdate)', () => {
  it('accepts only the fields to change', () => {
    expect(updateCategorySchema.parse({ icon: 'music' })).toEqual({
      icon: 'music',
    });
    expect(updateCategorySchema.parse({})).toEqual({});
  });

  it('refuses a slug with a clear message, even the same value', () => {
    const result = updateCategorySchema.safeParse({ slug: 'design' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({
      path: ['slug'],
      message: 'The slug cannot be changed after creation',
    });
  });

  it('refuses an unknown icon, and a max below the min sent with it', () => {
    expect(updateCategorySchema.safeParse({ icon: 'general2' }).success).toBe(
      false,
    );
    expect(
      updateCategorySchema.safeParse({ minPoints: 50, maxPoints: 40 }).success,
    ).toBe(false);
  });
});
