import { Body, Controller, Headers, HttpCode, Ip, Post } from '@nestjs/common';
import { Permissions, Public } from './authorization.decorators.js';
import { Permission } from './permissions.js';
import { CurrentUser } from '@nestjs/authentication';
import { resolveLanguage } from '../common/language.js';
import { User } from '../users/user.entity.js';
import * as authSchemas from './auth.schemas.js';
import { AuthService } from './auth.service.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) { }

  @Public()
  @Post('register') // 201
  register(
    @Body({ schema: authSchemas.registerSchema }) body: authSchemas.RegisterInput,
    @Ip() ip: string,
    @Headers('accept-language') acceptLanguage: string | undefined,
    @Headers('user-agent') userAgent: string | undefined,
  ) {
    return this.auth.register(body, ip, resolveLanguage(acceptLanguage), userAgent ?? null);
  }

  @Public()
  @Post('verify-email')
  @HttpCode(200)
  verifyEmail(@Body({ schema: authSchemas.verifyEmailSchema }) body: authSchemas.VerifyEmailInput) {
    return this.auth.verifyEmail(body.token);
  }

  @Permissions(Permission.RESEND_VERIFICATION)
  @Post('resend-verification')
  @HttpCode(204)
  resendVerification(@CurrentUser() user: User): Promise<void> {
    return this.auth.resendVerification(user);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  login(
    @Body({ schema: authSchemas.loginSchema }) body: authSchemas.LoginInput,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
  ) {
    return this.auth.login(body, ip, userAgent ?? null);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  refresh(
    @Body({ schema: authSchemas.refreshTokenSchema }) body: authSchemas.RefreshTokenInput,
    @Headers('user-agent') userAgent: string | undefined,
  ) {
    return this.auth.refresh(body.refreshToken, userAgent ?? null);
  }

  @Permissions(Permission.LOGOUT)
  @Post('logout')
  @HttpCode(204)
  logout(
    @CurrentUser('id') userId: string,
    @Body({ schema: authSchemas.refreshTokenSchema }) body: authSchemas.RefreshTokenInput,
  ): Promise<void> {
    return this.auth.logout(userId, body.refreshToken);
  }

  @Public()
  @Post('forgot-password')
  @HttpCode(204)
  forgotPassword(
    @Body({ schema: authSchemas.forgotPasswordSchema }) body: authSchemas.ForgotPasswordInput,
    @Ip() ip: string,
  ): Promise<void> {
    return this.auth.forgotPassword(body.email, ip);
  }

  @Public()
  @Post('reset-password')
  @HttpCode(204)
  resetPassword(@Body({ schema: authSchemas.resetPasswordSchema }) body: authSchemas.ResetPasswordInput): Promise<void> {
    return this.auth.resetPassword(body.token, body.password);
  }
}