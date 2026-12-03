import { updateMeSchema, createLinkSchema, updateLinkSchema, addProfileCategorySchema } from './profile.schemas.js';

describe('updateMeSchema', () => {
  it('accepts a partial body and trims text', () => {
    expect(updateMeSchema.parse({ fullName: '  Sara Ali  ', language: 'en' })).toEqual({
      fullName: 'Sara Ali',
      language: 'en',
    });
  });

  it('clears bio and city with null or an empty string', () => {
    expect(updateMeSchema.parse({ bio: null, city: '' })).toEqual({ bio: null, city: null });
    expect(updateMeSchema.parse({ bio: '   ' })).toEqual({ bio: null });
  });

  it('accepts an empty body', () => {
    expect(updateMeSchema.parse({})).toEqual({});
  });

  it.each([
    ['email (AUTH-R6)', { email: 'new@example.com' }],
    ['role', { role: 'ADMIN' }],
    ['points', { pointsAvailable: 100 }],
    ['short name', { fullName: 'Al' }],
    ['local phone', { phone: '0791234567' }],
    ['long bio', { bio: 'x'.repeat(501) }],
    ['long city', { city: 'x'.repeat(61) }],
    ['unknown language', { language: 'fr' }],
  ])('rejects %s', (_name, body) => {
    expect(updateMeSchema.safeParse(body).success).toBe(false);
  });
});

describe('createLinkSchema', () => {
  it('accepts an https link and trims the name', () => {
    expect(createLinkSchema.parse({ name: '  My portfolio ', url: 'https://behance.net/samer' })).toEqual({
      name: 'My portfolio',
      url: 'https://behance.net/samer',
    });
  });

  it.each([
    ['http link', { name: 'Site', url: 'http://example.com' }],
    ['javascript link', { name: 'Site', url: 'javascript:alert(1)' }],
    ['not a link', { name: 'Site', url: 'example.com' }],
    ['short name', { name: 'A', url: 'https://example.com' }],
    ['long name', { name: 'x'.repeat(41), url: 'https://example.com' }],
    ['long url', { name: 'Site', url: `https://example.com/${'a'.repeat(500)}` }],
    ['missing url', { name: 'Site' }],
    ['unknown key', { name: 'Site', url: 'https://example.com', order: 1 }],
  ])('rejects %s', (_name, body) => {
    expect(createLinkSchema.safeParse(body).success).toBe(false);
  });
});

describe('updateLinkSchema', () => {
  it('accepts one field or none, but still checks it', () => {
    expect(updateLinkSchema.safeParse({}).success).toBe(true);
    expect(updateLinkSchema.safeParse({ name: 'New name' }).success).toBe(true);
    expect(updateLinkSchema.safeParse({ url: 'http://example.com' }).success).toBe(false);
  });
});

describe('addProfileCategorySchema', () => {
  const categoryId = '3f6c2a9e-8b1d-4c7a-9e2f-1a2b3c4d5e6f';

  it('accepts a category alone, or with a trimmed custom name', () => {
    expect(addProfileCategorySchema.parse({ categoryId })).toEqual({ categoryId });
    expect(addProfileCategorySchema.parse({ categoryId, customName: '  Calligraphy ' })).toEqual({
      categoryId,
      customName: 'Calligraphy',
    });
  });

  it.each([
    ['bad id', { categoryId: 'nope' }],
    ['missing id', {}],
    ['short name', { categoryId, customName: 'A' }],
    ['long name', { categoryId, customName: 'x'.repeat(51) }],
    ['kind (removed)', { categoryId, kind: 'OFFER' }],
  ])('rejects %s', (_name, body) => {
    expect(addProfileCategorySchema.safeParse(body).success).toBe(false);
  });
});