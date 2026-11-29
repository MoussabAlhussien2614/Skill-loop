import { registerSchema } from './auth.schemas.js';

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