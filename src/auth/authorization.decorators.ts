import { SetMetadata } from '@nestjs/common';
import type { Permission } from './permissions.js';

export const IS_PUBLIC = Symbol('isPublic');
export const REQUIRED_PERMISSIONS = Symbol('requiredPermissions');

export const Public = () => SetMetadata(IS_PUBLIC, true);

export const Permissions = (...permissions: [Permission, ...Permission[]]) =>
  SetMetadata(REQUIRED_PERMISSIONS, permissions);
