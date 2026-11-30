import { applyDecorators, UseGuards } from '@nestjs/common';
import { AdminGuard } from './admin.guard.js';
import { VerifiedGuard } from './verified.guard.js';

/** Route needs an activated member (email verified + phone). Login is already required globally. */
export const RequireVerified = () => applyDecorators(UseGuards(VerifiedGuard));

/** Route is for admins only. */
export const RequireAdmin = () => applyDecorators(UseGuards(AdminGuard));

export { AdminGuard, VerifiedGuard };