import { HttpStatus } from '@nestjs/common';
import { AppException } from '../common/app.exception.js';
import type { User } from './user.entity.js';

/**
 * A "verified member" has a verified email AND a phone (SRS 1.5). Throws the
 * contract's 403s otherwise. The auth "verified member" guard can reuse this,
 * so both places give the same codes and messages.
 */
export function assertVerifiedMember(
  user: Pick<User, 'emailVerifiedAt' | 'phone'>,
): void {
  if (!user.emailVerifiedAt) {
    throw new AppException(
      HttpStatus.FORBIDDEN,
      'EMAIL_NOT_VERIFIED',
      'Please verify your email first',
    );
  }
  if (!user.phone) {
    throw new AppException(
      HttpStatus.FORBIDDEN,
      'PHONE_REQUIRED',
      'Please add your phone number first',
    );
  }
}
