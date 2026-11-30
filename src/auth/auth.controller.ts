import { Body, Controller, Headers, HttpCode, Ip, Post } from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { resolveLanguage } from '../common/language.js';
import { User } from '../users/user.entity.js';
import {
  type LoginInput, loginSchema,
  type RefreshTokenInput, refreshTokenSchema,
  type RegisterInput, registerSchema,
  type VerifyEmailInput, verifyEmailSchema,
} from './auth.schemas.js';
import { AuthService } from './auth.service.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) { }

  @Public()
  @Post('register') // 201
  register(
    @Body({ schema: registerSchema }) body: RegisterInput,
    @Headers('accept-language') acceptLanguage: string | undefined,
    @Headers('user-agent') userAgent: string | undefined,
  ) {
    return this.auth.register(body, resolveLanguage(acceptLanguage), userAgent ?? null);
  }

  @Public()
  @Post('verify-email')
  @HttpCode(200)
  verifyEmail(@Body({ schema: verifyEmailSchema }) body: VerifyEmailInput) {
    return this.auth.verifyEmail(body.token);
  }

  @Post('resend-verification')
  @HttpCode(204)
  resendVerification(@CurrentUser() user: User): Promise<void> {
    return this.auth.resendVerification(user);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  login(
    @Body({ schema: loginSchema }) body: LoginInput,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
  ) {
    return this.auth.login(body, ip, userAgent ?? null);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  refresh(
    @Body({ schema: refreshTokenSchema }) body: RefreshTokenInput,
    @Headers('user-agent') userAgent: string | undefined,
  ) {
    return this.auth.refresh(body.refreshToken, userAgent ?? null);
  }

  @Post('logout')
  @HttpCode(204)
  logout(
    @CurrentUser('id') userId: string,
    @Body({ schema: refreshTokenSchema }) body: RefreshTokenInput,
  ): Promise<void> {
    return this.auth.logout(userId, body.refreshToken);
  }
}