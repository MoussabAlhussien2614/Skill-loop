import { Injectable } from '@nestjs/common';
import { TokenService } from '@nestjs/authentication';
import { RefreshTokenService } from './refresh-token.service.js';

/** The AuthTokens object from the OpenAPI contract. */
export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresIn: number; // seconds
}

export const ACCESS_TTL_SECONDS = 15 * 60;

@Injectable()
export class AuthTokensService {
  constructor(
    private readonly accessTokens: TokenService,
    private readonly refreshTokens: RefreshTokenService,
  ) { }

  async issueAccess(userId: string): Promise<Pick<AuthTokens, 'accessToken' | 'accessTokenExpiresIn'>> {
    const { accessToken } = await this.accessTokens.issue(userId, { method: 'password' });
    return { accessToken, accessTokenExpiresIn: ACCESS_TTL_SECONDS };
  }

  /** Used by register, login and Google login. */
  async issue(userId: string, userAgent: string | null): Promise<AuthTokens> {
    const access = await this.issueAccess(userId);
    const refreshToken = await this.refreshTokens.issue(userId, userAgent);
    return { ...access, refreshToken };
  }
}
