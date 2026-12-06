import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppException } from '../../common/app.exception.js';
import { authUserFrom } from '../auth-user.js';
import { IS_PUBLIC, REQUIRED_PERMISSIONS } from '../authorization.decorators.js';
import { hasPermissions, type Permission } from '../permissions.js';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const required = this.reflector.getAllAndOverride<readonly Permission[]>(
      REQUIRED_PERMISSIONS,
      targets,
    );
    if (!required?.length || !hasPermissions(authUserFrom(context).role, required)) {
      throw new AppException(403, 'FORBIDDEN', 'You are not allowed to do this');
    }
    return true;
  }
}
