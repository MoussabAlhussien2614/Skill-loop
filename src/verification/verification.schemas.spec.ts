import {
  adminVerificationListSchema,
  createVerificationSchema,
  reasonSchema,
} from './verification.schemas.js';

describe('verification schemas', () => {
  const link = { name: 'GitHub', url: 'https://github.com/reem' };

  it('accepts 1+ https links and an optional note', () => {
    expect(createVerificationSchema.safeParse({ links: [link] }).success).toBe(
      true,
    );
    expect(
      createVerificationSchema.safeParse({ links: [link], note: 'Hello' })
        .success,
    ).toBe(true);
  });

  it.each([
    ['no links', { links: [] }],
    ['an http link', { links: [{ name: 'Site', url: 'http://example.com' }] }],
    [
      'a name of 1 character',
      { links: [{ name: 'G', url: 'https://github.com/reem' }] },
    ],
    ['a note over 500 characters', { links: [link], note: 'x'.repeat(501) }],
  ])('rejects %s', (_label, body) => {
    expect(createVerificationSchema.safeParse(body).success).toBe(false);
  });

  it('needs a reason of 10-500 characters', () => {
    expect(reasonSchema.safeParse({ reason: 'too short' }).success).toBe(false);
    expect(
      reasonSchema.safeParse({ reason: 'The links are broken.' }).success,
    ).toBe(true);
  });

  it('lists PENDING requests by default', () => {
    expect(adminVerificationListSchema.parse({})).toEqual({
      status: 'PENDING',
      page: 1,
      pageSize: 20,
    });
  });
});
