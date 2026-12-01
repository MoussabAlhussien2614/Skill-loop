import { updateMeSchema } from './profile.schemas.js';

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