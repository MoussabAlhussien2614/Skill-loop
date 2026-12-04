import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, Not, Repository } from 'typeorm';
import { AppException } from '../common/app.exception.js';
import { RefreshToken } from './refresh-token.entity.js';
import { generateToken, hashToken } from './token.util.js';

const REFRESH_TTL_DAYS = 30;

const invalidToken = () =>
  new AppException(401, 'INVALID_TOKEN', 'Invalid or expired token');

@Injectable()
export class RefreshTokenService {
  constructor(
    @InjectRepository(RefreshToken)
    private readonly tokens: Repository<RefreshToken>,
    private readonly dataSource: DataSource,
  ) { }

  /** Creates a refresh token for a sign-in and returns the raw value. */
  async issue(userId: string, userAgent: string | null): Promise<string> {
    const raw = generateToken('rt_');
    await this.tokens.insert({
      userId,
      tokenHash: hashToken(raw),
      userAgent,
      expiresAt: this.expiry(),
    });
    return raw;
  }

  /**
   * Spends the token and issues a new one (AUTH-09).
   * A spent token used again is theft: its whole chain is revoked.
   * The caller must check the user's status (ACCOUNT_SUSPENDED) after this.
   */
  async rotate(
    raw: string,
    userAgent: string | null,
  ): Promise<{ userId: string; refreshToken: string }> {
    const current = await this.tokens.findOneBy({ tokenHash: hashToken(raw) });
    if (!current || current.expiresAt <= new Date()) throw invalidToken();

    const next = generateToken('rt_');
    const reused = await this.dataSource.transaction(async (manager) => {
      const spent = await manager.update(
        RefreshToken,
        { id: current.id, revokedAt: IsNull() },
        { revokedAt: new Date() },
      );
      if (!spent.affected) return true; // already spent: someone is replaying it

      const inserted = await manager.insert(RefreshToken, {
        userId: current.userId,
        tokenHash: hashToken(next),
        userAgent,
        expiresAt: this.expiry(),
      });
      await manager.update(
        RefreshToken,
        { id: current.id },
        { replacedById: inserted.identifiers[0].id as string },
      );
      return false;
    });

    if (reused) {
      await this.revokeChain(current.replacedById);
      throw invalidToken();
    }
    return { userId: current.userId, refreshToken: next };
  }

  /** Logout (AUTH-10). Only the owner can revoke; unknown or revoked tokens are ignored. */
  async revoke(raw: string, userId: string): Promise<void> {
    await this.tokens.update(
      { tokenHash: hashToken(raw), userId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  /**
   * Password reset (AUTH-12) and suspension: every device must sign in again.
   * `keepRaw` spares one of the user's own refresh tokens (the device that just
   * changed the password, AUTH-13). A token that is not this user's matches no
   * row, so it spares nothing.
   */
  async revokeAllForUser(
    userId: string,
    manager?: EntityManager,
    keepRaw?: string,
  ): Promise<void> {
    const repo = manager ? manager.getRepository(RefreshToken) : this.tokens;
    await repo.update(
      {
        userId,
        revokedAt: IsNull(),
        ...(keepRaw ? { tokenHash: Not(hashToken(keepRaw)) } : {}),
      },
      { revokedAt: new Date() },
    );
  }

  /** Follows replaced_by_id forward and revokes every token still alive in the chain. */
  private async revokeChain(startId: string | null): Promise<void> {
    let id = startId;
    while (id) {
      const token = await this.tokens.findOneBy({ id });
      if (!token) return;
      await this.tokens.update(
        { id, revokedAt: IsNull() },
        { revokedAt: new Date() },
      );
      id = token.replacedById;
    }
  }

  private expiry(): Date {
    return new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);
  }
}
