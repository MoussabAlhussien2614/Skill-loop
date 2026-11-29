import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, Repository } from 'typeorm';
import { AppException } from '../common/app.exception.js';
import { pageOf, skipTake, type Page } from '../common/pagination.js';
import { MailService, type MailMessage } from '../mail/mail.service.js';
import { sendSafely } from '../mail/send-safely.js';
import { SettingsService } from '../settings/settings.service.js';
import { hasVerifiedBadge } from '../users/user-summary.js';
import { User } from '../users/user.entity.js';
import { assertVerifiedMember } from '../users/verified-member.js';
import { GiftsService } from '../wallet/gifts.service.js';
import { VerificationRequest } from './verification-request.entity.js';
import {
  toAdminVerificationRequestResponse,
  toVerificationRequestResponse,
  type AdminVerificationRequestResponse,
  type MyVerificationResponse,
  type VerificationRequestResponse,
} from './verification.responses.js';
import type {
  AdminVerificationListQuery,
  CreateVerificationInput,
} from './verification.schemas.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const ADMIN_RELATIONS = { user: true, reviewer: true, revoker: true } as const;

/** Verified badge (SRS 5.8, VER-01 → VER-09, VER-R1 → VER-R4). */
@Injectable()
export class VerificationService {
  private readonly logger = new Logger(VerificationService.name);

  constructor(
    @InjectRepository(VerificationRequest)
    private readonly requests: Repository<VerificationRequest>,
    private readonly dataSource: DataSource,
    private readonly gifts: GiftsService,
    private readonly settings: SettingsService,
    private readonly mail: MailService,
  ) {}

  // ---------------------------------------------------------------- member

  /** GET /me/verification (VER-08). */
  async getMine(user: User): Promise<MyVerificationResponse> {
    const latest = await this.latestRequest(this.dataSource.manager, user.id);
    return {
      hasVerifiedBadge: hasVerifiedBadge(user),
      latestRequest: latest ? toVerificationRequestResponse(latest) : null,
      canRequestAt: await this.canRequestAt(user, latest, new Date()),
    };
  }

  /** POST /me/verification (VER-01, VER-02, VER-06). */
  async request(
    userId: string,
    input: CreateVerificationInput,
  ): Promise<VerificationRequestResponse> {
    const maxLinks = await this.settings.get('badge.max_links');
    if (input.links.length > maxLinks) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        'Some fields are invalid',
        [{ field: 'links', message: `At most ${maxLinks} links` }],
      );
    }

    return this.dataSource.transaction(async (manager) => {
      // Locking the member's row makes two requests sent at once run one after the other.
      const user = await this.lockUser(manager, userId);
      assertVerifiedMember(user);
      if (hasVerifiedBadge(user)) {
        throw new AppException(
          HttpStatus.CONFLICT,
          'ALREADY_EXISTS',
          'You already have the verified badge',
        );
      }

      const latest = await this.latestRequest(manager, userId);
      if (latest?.status === 'PENDING') {
        throw new AppException(
          HttpStatus.CONFLICT,
          'ALREADY_EXISTS',
          'You already have a pending request',
        );
      }
      const now = new Date();
      const canRequestAt = await this.canRequestAt(user, latest, now);
      if (canRequestAt && canRequestAt > now)
        throw reapplyTooSoon(canRequestAt);

      const repo = manager.getRepository(VerificationRequest);
      const saved = await repo.save(
        repo.create({
          userId,
          links: input.links,
          note: input.note ?? null,
          status: 'PENDING',
        }),
      );
      return toVerificationRequestResponse(saved);
    });
  }

  // ----------------------------------------------------------------- admin

  /** GET /admin/verification-requests: by status (default PENDING), oldest first. */
  async list(
    query: AdminVerificationListQuery,
  ): Promise<Page<AdminVerificationRequestResponse>> {
    const [rows, total] = await this.requests.findAndCount({
      where: { status: query.status },
      relations: ADMIN_RELATIONS,
      order: { createdAt: 'ASC' },
      ...skipTake(query),
    });
    return pageOf(rows.map(toAdminVerificationRequestResponse), total, query);
  }

  /** GET /admin/verification-requests/{id}. */
  async get(id: string): Promise<AdminVerificationRequestResponse> {
    const request = await this.requests.findOne({
      where: { id },
      relations: ADMIN_RELATIONS,
    });
    if (!request) throw notFound();
    return toAdminVerificationRequestResponse(request);
  }

  /**
   * POST /admin/verification-requests/{id}/approve (VER-03, VER-05, VER-R1,
   * VER-R2): badge + first-time bonus in one transaction.
   */
  async approve(
    id: string,
    adminId: string,
  ): Promise<AdminVerificationRequestResponse> {
    const { user, bonusPoints } = await this.dataSource.transaction(
      async (manager) => {
        const userId = await this.decide(manager, id, {
          status: 'APPROVED',
          reviewedBy: adminId,
          reviewedAt: new Date(),
        });
        await manager.update(
          User,
          { id: userId },
          { verifiedBadgeAt: new Date() },
        );
        const bonus = await this.gifts.grantBadgeBonusIfEligible(
          manager,
          userId,
        );
        return {
          user: await manager
            .getRepository(User)
            .findOneByOrFail({ id: userId }),
          bonusPoints: bonus.granted ? bonus.points : 0,
        };
      },
    );

    await this.email(user, 'BADGE_APPROVED', { bonusPoints });
    return this.get(id);
  }

  /** POST /admin/verification-requests/{id}/reject (VER-03, VER-06). */
  async reject(
    id: string,
    adminId: string,
    reason: string,
  ): Promise<AdminVerificationRequestResponse> {
    const reviewedAt = new Date();
    const userId = await this.dataSource.transaction((manager) =>
      this.decide(manager, id, {
        status: 'REJECTED',
        reviewReason: reason,
        reviewedBy: adminId,
        reviewedAt,
      }),
    );

    const user = await this.dataSource
      .getRepository(User)
      .findOneByOrFail({ id: userId });
    await this.email(user, 'BADGE_REJECTED', {
      reason,
      canRequestAt: (await this.waitUntil(reviewedAt)).toISOString(),
    });
    return this.get(id);
  }

  /**
   * POST /admin/users/{id}/remove-badge (VER-07, VER-R1): clears the badge,
   * marks the approved request REVOKED. No points are taken back.
   */
  async removeBadge(
    userId: string,
    adminId: string,
    reason: string,
  ): Promise<AdminVerificationRequestResponse> {
    const revokedAt = new Date();
    const { user, requestId } = await this.dataSource.transaction(
      async (manager) => {
        const locked = await manager.getRepository(User).findOne({
          where: { id: userId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!locked) throw notFound('Member not found');
        if (!hasVerifiedBadge(locked)) {
          throw new AppException(
            HttpStatus.CONFLICT,
            'INVALID_STATE_TRANSITION',
            'This member has no verified badge',
          );
        }
        await manager.update(User, { id: userId }, { verifiedBadgeAt: null });

        const approved = await manager
          .getRepository(VerificationRequest)
          .findOne({
            where: { userId, status: 'APPROVED' },
            order: { reviewedAt: 'DESC' },
          });
        if (!approved)
          throw new Error(`User ${userId} has a badge but no APPROVED request`);
        await manager.update(
          VerificationRequest,
          { id: approved.id },
          {
            status: 'REVOKED',
            revokedReason: reason,
            revokedBy: adminId,
            revokedAt,
          },
        );
        return { user: locked, requestId: approved.id };
      },
    );

    await this.email(user, 'BADGE_REMOVED', {
      reason,
      canRequestAt: (await this.waitUntil(revokedAt)).toISOString(),
    });
    return this.get(requestId);
  }

  /** For the admin dashboard (`pendingVerificationRequests`). */
  countPending(): Promise<number> {
    return this.requests.countBy({ status: 'PENDING' });
  }

  // --------------------------------------------------------------- helpers

  /** PENDING → APPROVED / REJECTED in one statement; returns the member id. */
  private async decide(
    manager: EntityManager,
    id: string,
    changes: Partial<VerificationRequest>,
  ): Promise<string> {
    const result = await manager
      .createQueryBuilder()
      .update(VerificationRequest)
      .set(changes)
      .where('"id" = :id AND "status" = :pending', { id, pending: 'PENDING' })
      .returning('"user_id"')
      .execute();
    const row = (result.raw as Array<{ user_id: string }>)[0];
    if (row) return row.user_id;

    const exists = await manager
      .getRepository(VerificationRequest)
      .existsBy({ id });
    if (!exists) throw notFound();
    throw new AppException(
      HttpStatus.CONFLICT,
      'INVALID_STATE_TRANSITION',
      'This request was already decided',
    );
  }

  private async lockUser(
    manager: EntityManager,
    userId: string,
  ): Promise<User> {
    const user = await manager.getRepository(User).findOne({
      where: { id: userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!user) throw notFound('Member not found');
    return user;
  }

  private latestRequest(
    manager: EntityManager,
    userId: string,
  ): Promise<VerificationRequest | null> {
    return manager.getRepository(VerificationRequest).findOne({
      where: { userId },
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * VER-06, VER-07, VER-R3: the wait is counted from the latest rejection or
   * removal. Null when a request is allowed now, pending, or the badge is active.
   */
  private async canRequestAt(
    user: User,
    latest: VerificationRequest | null,
    now: Date,
  ): Promise<Date | null> {
    if (hasVerifiedBadge(user) || !latest) return null;
    const endedAt =
      latest.status === 'REJECTED'
        ? latest.reviewedAt
        : latest.status === 'REVOKED'
          ? latest.revokedAt
          : null;
    if (!endedAt) return null;
    const allowedAt = await this.waitUntil(endedAt);
    return allowedAt > now ? allowedAt : null;
  }

  private async waitUntil(from: Date): Promise<Date> {
    const days = await this.settings.get('badge.reapply_days');
    return new Date(from.getTime() + days * DAY_MS);
  }

  private email(
    user: User,
    template: MailMessage['template'],
    data: MailMessage['data'],
  ): Promise<void> {
    return sendSafely(
      this.mail,
      { to: user.email, language: user.language, template, data },
      this.logger,
    );
  }
}

function notFound(message = 'Verification request not found'): AppException {
  return new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', message);
}

/** 422 BADGE_REAPPLY_TOO_SOON with `canRequestAt` as the detail value (SRS 16, v1.3.1). */
export function reapplyTooSoon(canRequestAt: Date): AppException {
  const iso = canRequestAt.toISOString();
  return new AppException(
    HttpStatus.UNPROCESSABLE_ENTITY,
    'BADGE_REAPPLY_TOO_SOON',
    'You can send a new verification request later',
    [
      {
        field: 'canRequestAt',
        message: `You can request again on ${iso.slice(0, 10)}`,
        value: iso,
      },
    ],
  );
}
