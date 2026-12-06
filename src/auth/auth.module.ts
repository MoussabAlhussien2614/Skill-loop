import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthenticationModule } from '@nestjs/authentication';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Env } from '../config/env.validation.js';
import { User } from '../users/user.entity.js';
import { AuthTokensService } from './auth-tokens.service.js';
import { EmailToken } from './email-token.entity.js';
import { JwtAuth } from './jwt-auth.provider.js';
import { RefreshToken } from './refresh-token.entity.js';
import { RefreshTokenService } from './refresh-token.service.js';
import { UsersModule } from '../users/users.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { MailModule } from '../mail/mail.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';
import { EmailTokenService } from './email-token.service.js';
import { LoginAttemptsService } from './login-attempts.service.js';
import { MePasswordController } from './me-password.controller.js';
import { ForgotPasswordLimiter } from './forgot-password.limiter.js';
import { RateLimiter } from '../common/rate-limiter.js';
import { AuthCleanupJob } from './auth-cleanup.job.js';

@Module({
  imports: [
    AuthenticationModule.forRootAsync({
      globalGuard: false,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        accessToken: {
          key: config.get('JWT_SECRET', { infer: true }),
          ttl: '15m',
        },
        refreshToken: false, // we store hashed refresh tokens ourselves (ERD)
      }),
    }),
    TypeOrmModule.forFeature([User, RefreshToken, EmailToken]),
    UsersModule,
    WalletModule,
    MailModule,
  ],
  controllers: [AuthController, MePasswordController],
  providers: [
    JwtAuth, RefreshTokenService, AuthTokensService,
    AuthService, PasswordService, EmailTokenService,
    LoginAttemptsService, ForgotPasswordLimiter, RateLimiter,
    AuthCleanupJob,
  ],
  exports: [AuthTokensService, RefreshTokenService],
})
export class AuthModule {}
