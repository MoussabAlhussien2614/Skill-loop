import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { AppException } from '../../common/app.exception.js';
import { authUserFrom } from '../auth-user.js';

/** An "activated" member: email verified AND phone added (SRV-R3, PAY-02). */
@Injectable()
export class VerifiedGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const user = authUserFrom(context);
    if (!user.emailVerified) {
      throw new AppException(403, 'EMAIL_NOT_VERIFIED', 'Verify your email first');
    }
    if (!user.phone) {
      throw new AppException(403, 'PHONE_REQUIRED', 'Add your phone number first');
    }
    return true;
  }
}