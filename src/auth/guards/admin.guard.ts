import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { AppException } from '../../common/app.exception.js';
import { authUserFrom } from '../auth-user.js';

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (authUserFrom(context).role !== 'ADMIN') {
      throw new AppException(403, 'FORBIDDEN', 'Admins only');
    }
    return true;
  }
}