import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, Repository } from 'typeorm';
import { AdminActionsService } from '../admin-actions/admin-actions.service.js';
import { z } from 'zod';
import { AppException } from '../common/app.exception.js';
import { pageOf, skipTake, type Page } from '../common/pagination.js';
import { RateLimiter } from '../common/rate-limiter.js';
import { MailService } from '../mail/mail.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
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

/** NFR-03: POST /me/verification per member. A real member sends one request at a time anyway. */
const REQUEST_LIMIT = {
  bucket: 'badge-request',
  max: 5,
  windowMs: 60 * 60 * 1000,
};
const ADMIN_RELATIONS = { user: true, reviewer: true, revoker: true } as const;

/** Verified badge (SRS 5.8, VER-01 → VER-09, VER-R1 → VER-R4). */
@Injectable()
export class VerificationService {
  constructor(
    @InjectRepository(VerificationRequest)
    private readonly requests: Repository<VerificationRequest>,
    private readonly dataSource: DataSource,
    private readonly gifts: GiftsService,
    private readonly settings: SettingsService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
    private readonly limiter: RateLimiter,
    private readonly adminActions: AdminActionsService,
  ) {}

  // ---------------------------------------------------------------- member

  /** GET /me/verification for the logged-in member's id (a deleted account is 401). */
  async getMineFor(userId: string): Promise<MyVerificationResponse> {
    const user = await this.dataSource
      .getRepository(User)
      .findOneBy({ id: userId });
    if (!user) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        'Login required',
      );
    }
    return this.getMine(user);
  }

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
    // NFR-03, first, so a limited request costs nothing more (429 RATE_LIMITED).
    this.limiter.hit(
      REQUEST_LIMIT.bucket,
      userId,
      REQUEST_LIMIT.max,
      REQUEST_LIMIT.windowMs,
    );
    const maxLinks = await this.settings.getNumber('badge.max_links');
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
    assertUuid(id);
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
    assertUuid(id);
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
        await this.adminActions.log(manager, {
          adminId,
          action: 'BADGE_APPROVED',
          targetType: 'verification_request',
          targetId: id,
          details: { userId, bonusPoints: bonus.granted ? bonus.points : 0 },
        });
        await this.notifications.notify(manager, {
          userId, type: 'BADGE_APPROVED',
          data: { requestId: id, bonusPoints: bonus.granted ? bonus.points : 0 },
        });
        return {
          user: await manager
            .getRepository(User)
            .findOneByOrFail({ id: userId }),
          bonusPoints: bonus.granted ? bonus.points : 0,
        };
      },
    );

    // After the commit, and never awaited: MailService never throws (it logs).
    void this.mail.sendBadgeApproved(user, bonusPoints);
    return this.get(id);
  }

  /** POST /admin/verification-requests/{id}/reject (VER-03, VER-06). */
  async reject(
    id: string,
    adminId: string,
    reason: string,
  ): Promise<AdminVerificationRequestResponse> {
    assertUuid(id);
    const reviewedAt = new Date();
    const userId = await this.dataSource.transaction(async (manager) => {
      const memberId = await this.decide(manager, id, {
        status: 'REJECTED',
        reviewReason: reason,
        reviewedBy: adminId,
        reviewedAt,
      });
      await this.adminActions.log(manager, {
        adminId,
        action: 'BADGE_REJECTED',
        targetType: 'verification_request',
        targetId: id,
        details: { userId: memberId, reason },
      });
      const days = await this.settings.getNumber('badge.reapply_days', manager);
      const canRequestAt = new Date(reviewedAt.getTime() + days * DAY_MS).toISOString();
      await this.notifications.notify(manager, {
        userId: memberId, type: 'BADGE_REJECTED',
        data: { requestId: id, canRequestAt },
      });
      return memberId;
    });

    const user = await this.dataSource
      .getRepository(User)
      .findOneByOrFail({ id: userId });
    void this.mail.sendBadgeRejected(
      user,
      reason,
      await this.waitUntil(reviewedAt),
    );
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
    assertUuid(userId, 'Member not found');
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
        await this.adminActions.log(manager, {
          adminId,
          action: 'BADGE_REMOVED',
          targetType: 'user',
          targetId: userId,
          details: { requestId: approved.id, reason },
        });
        await this.notifications.notify(manager, {
          userId, type: 'BADGE_REMOVED', data: { requestId: approved.id },
        });
        return { user: locked, requestId: approved.id };
      },
    );

    void this.mail.sendBadgeRemoved(
      user,
      reason,
      await this.waitUntil(revokedAt),
    );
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
    const days = await this.settings.getNumber('badge.reapply_days');
    return new Date(from.getTime() + days * DAY_MS);
  }
}

/** A malformed id is simply not found (no 500 from PostgreSQL's uuid parser). */
function assertUuid(id: string, message?: string): void {
  if (!z.uuid().safeParse(id).success) throw notFound(message);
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
