import { Body, Controller, HttpCode, Ip, Post } from '@nestjs/common';
import { Permissions } from './authorization.decorators.js';
import { Permission } from './permissions.js';
import { CurrentUser } from '@nestjs/authentication';
import { User } from '../users/user.entity.js';
import { type ChangePasswordInput, changePasswordSchema } from './auth.schemas.js';
import { AuthService } from './auth.service.js';

@Controller('me')
export class MePasswordController {
  constructor(private readonly auth: AuthService) {}

  @Permissions(Permission.CHANGE_PASSWORD)
  @Post('change-password')
  @HttpCode(204)
  changePassword(
    @CurrentUser() user: User,
    @Body({ schema: changePasswordSchema }) body: ChangePasswordInput,
    @Ip() ip: string,
  ): Promise<void> {
    return this.auth.changePassword(user, body, ip);
  }
}