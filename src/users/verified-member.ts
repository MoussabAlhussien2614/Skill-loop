import { HttpStatus } from '@nestjs/common';
import { AppException } from '../common/app.exception.js';
import type { User } from './user.entity.js';

/**
 * A "verified member" has a verified email AND a phone (SRS 1.5). Throws the
 * same 403s, codes and messages as VerifiedGuard (src/auth/guards), for
 * services that re-check inside their transaction on a freshly locked row.
 */
export function assertVerifiedMember(
  user: Pick<User, 'emailVerifiedAt' | 'phone'>,
): void {
  if (!user.emailVerifiedAt) {
    throw new AppException(
      HttpStatus.FORBIDDEN,
      'EMAIL_NOT_VERIFIED',
      'Verify your email first',
    );
  }
  if (!user.phone) {
    throw new AppException(
      HttpStatus.FORBIDDEN,
      'PHONE_REQUIRED',
      'Add your phone number first',
    );
  }
}
