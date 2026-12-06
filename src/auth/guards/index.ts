import { applyDecorators, UseGuards } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { PermissionsGuard } from './permissions.guard.js';
import { VerifiedGuard } from './verified.guard.js';

/** Route needs an activated member (email verified + phone). Login is already required globally. */
export const RequireVerified = () => applyDecorators(UseGuards(VerifiedGuard));

export const AUTH_GUARD_PROVIDERS = [
  { provide: APP_GUARD, useClass: JwtAuthGuard },
  { provide: APP_GUARD, useClass: PermissionsGuard },
];
