import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { AppException } from '../common/app.exception.js';
import type { User } from '../users/user.entity.js';
import type { UserRole } from './permissions.js';

/** What other features may rely on about the logged-in member. Keep it small and stable. */
export interface AuthUser {
  id: string;
  role: UserRole;
  emailVerified: boolean;
  phone: string | null;
}

export function toAuthUser(user: Pick<User, 'id' | 'role' | 'phone' | 'emailVerifiedAt'>): AuthUser {
  return {
    id: user.id,
    role: user.role,
    emailVerified: user.emailVerifiedAt !== null,
    phone: user.phone,
  };
}

/** Reads the member that JwtAuth loaded for this request (fresh from the database every time). */
export function authUserFrom(context: ExecutionContext): AuthUser {
  const request = context.switchToHttp().getRequest<{ user?: User }>();
  if (!request.user) throw new AppException(401, 'UNAUTHENTICATED', 'Login required');
  return toAuthUser(request.user);
}

/** `@CurrentAuthUser() user: AuthUser` */
export const CurrentAuthUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser => authUserFrom(context),
);
