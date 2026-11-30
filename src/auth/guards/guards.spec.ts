import type { ExecutionContext } from '@nestjs/common';
import { AdminGuard } from './admin.guard.js';
import { VerifiedGuard } from './verified.guard.js';

const contextFor = (user: object | undefined) =>
  ({ switchToHttp: () => ({ getRequest: () => ({ user }) }) }) as unknown as ExecutionContext;

const member = { id: '1', role: 'USER', phone: '+962791234567', emailVerifiedAt: new Date() };

const codeOf = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return ((error as { getResponse(): { code: string } }).getResponse()).code;
  }
  return 'NO_ERROR';
};

describe('VerifiedGuard', () => {
  const guard = new VerifiedGuard();
  it('lets an activated member in', () => {
    expect(guard.canActivate(contextFor(member))).toBe(true);
  });
  it('asks for the email first', () => {
    expect(codeOf(() => guard.canActivate(contextFor({ ...member, emailVerifiedAt: null, phone: null })))).toBe('EMAIL_NOT_VERIFIED');
  });
  it('then asks for the phone', () => {
    expect(codeOf(() => guard.canActivate(contextFor({ ...member, phone: null })))).toBe('PHONE_REQUIRED');
  });
});

describe('AdminGuard', () => {
  const guard = new AdminGuard();
  it('lets an admin in', () => {
    expect(guard.canActivate(contextFor({ ...member, role: 'ADMIN' }))).toBe(true);
  });
  it('refuses a normal member', () => {
    expect(codeOf(() => guard.canActivate(contextFor(member)))).toBe('FORBIDDEN');
  });
});