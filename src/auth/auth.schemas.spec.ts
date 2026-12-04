import { changePasswordSchema, registerSchema, resetPasswordSchema } from './auth.schemas.js';

const valid = {
  fullName: 'Samer Haddad',
  email: 'Samer@Example.com',
  phone: '+962791234567',
  password: 'Secret123',
  passwordConfirmation: 'Secret123',
};

describe('registerSchema', () => {
  it('accepts a valid body and lowercases the email', () => {
    expect(registerSchema.parse(valid).email).toBe('samer@example.com');
  });
  it.each([
    ['short password', { password: 'Ab1', passwordConfirmation: 'Ab1' }],
    ['no number', { password: 'Secretabc', passwordConfirmation: 'Secretabc' }],
    ['no letter', { password: '12345678', passwordConfirmation: '12345678' }],
    ['mismatch', { passwordConfirmation: 'Other123' }],
    ['local phone', { phone: '0791234567' }],
    ['short name', { fullName: 'Al' }],
    ['unknown key', { role: 'ADMIN' }],
  ])('rejects %s', (_name, patch) => {
    expect(registerSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });
});

describe('resetPasswordSchema', () => {
  const valid = { token: 'rp_abc', password: 'Secret123', passwordConfirmation: 'Secret123' };
  it('accepts a valid body', () => expect(resetPasswordSchema.safeParse(valid).success).toBe(true));
  it.each([
    ['weak password', { password: 'abc', passwordConfirmation: 'abc' }],
    ['mismatch', { passwordConfirmation: 'Other123' }],
    ['missing token', { token: '' }],
  ])('rejects %s', (_name, patch) => {
    expect(resetPasswordSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });
});

describe('changePasswordSchema', () => {
  const valid = { currentPassword: 'Old12345', newPassword: 'Secret123', newPasswordConfirmation: 'Secret123' };
  it('accepts a valid body', () => expect(changePasswordSchema.safeParse(valid).success).toBe(true));
  it('rejects a mismatch', () => {
    expect(changePasswordSchema.safeParse({ ...valid, newPasswordConfirmation: 'x' }).success).toBe(false);
  });
  it('accepts the optional currentRefreshToken', () => {
    expect(changePasswordSchema.safeParse({ ...valid, currentRefreshToken: 'rt_abc' }).success).toBe(true);
  });
  it.each([[''], ['x'.repeat(201)], [123]])('rejects a currentRefreshToken of %j', (value) => {
    expect(changePasswordSchema.safeParse({ ...valid, currentRefreshToken: value }).success).toBe(false);
  });
});