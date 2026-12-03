import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, IsNull, MoreThan, Repository } from 'typeorm';
import { AppException } from '../common/app.exception.js';
import { EmailToken } from './email-token.entity.js';
import { generateToken, hashToken } from './token.util.js';

export type EmailTokenType = EmailToken['type'];

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const TTL: Record<EmailTokenType, number> = { VERIFY_EMAIL: DAY, RESET_PASSWORD: HOUR };
const PREFIX: Record<EmailTokenType, string> = { VERIFY_EMAIL: 've_', RESET_PASSWORD: 'rp_' };

const RESEND_GAP_MS = 60_000;
const RESEND_MAX_PER_DAY = 5;

@Injectable()
export class EmailTokenService {
  constructor(@InjectRepository(EmailToken) private readonly tokens: Repository<EmailToken>) {}

  /** New token; the user's earlier unused tokens of the same type stop working (AUTH-R5). */
  async issue(manager: EntityManager, userId: string, type: EmailTokenType): Promise<string> {
    const raw = generateToken(PREFIX[type]);
    await manager.update(EmailToken, { userId, type, usedAt: IsNull() }, { usedAt: new Date() });
    await manager.insert(EmailToken, {
      userId,
      type,
      tokenHash: hashToken(raw),
      expiresAt: new Date(Date.now() + TTL[type]),
    });
    return raw;
  }

  /** Spends a token and returns its user id. One atomic UPDATE, so two clicks can't both win. */
  async consume(manager: EntityManager, raw: string, type: EmailTokenType): Promise<string> {
    const result = await manager
      .createQueryBuilder()
      .update(EmailToken)
      .set({ usedAt: () => 'now()' })
      .where('token_hash = :hash AND type = :type AND used_at IS NULL AND expires_at > now()', {
        hash: hashToken(raw),
        type,
      })
      .returning('user_id')
      .execute();
    const row = (result.raw as Array<{ user_id: string }>)[0];
    if (!row) throw new AppException(401, 'INVALID_TOKEN', 'Invalid or expired token');
    return row.user_id;
  }

  /** AUTH-03: once a minute and 5 a day. Counted from the tokens already issued. */
  async assertResendAllowed(userId: string): Promise<void> {
    const now = Date.now();
    const recent = await this.tokens.find({
      where: { userId, type: 'VERIFY_EMAIL', createdAt: MoreThan(new Date(now - DAY)) },
      order: { createdAt: 'ASC' },
      select: { id: true, createdAt: true },
    });

    const last = recent.at(-1);
    if (last) {
      const wait = Math.ceil((last.createdAt.getTime() + RESEND_GAP_MS - now) / 1000);
      if (wait > 0) throw this.tooMany(wait);
    }
    if (recent.length >= RESEND_MAX_PER_DAY) {
      const wait = Math.ceil((recent[0].createdAt.getTime() + DAY - now) / 1000);
      throw this.tooMany(wait);
    }
  }

  private tooMany(retryAfterSeconds: number): AppException {
    return new AppException(429, 'RATE_LIMITED', 'Too many requests', undefined, retryAfterSeconds);
  }
}