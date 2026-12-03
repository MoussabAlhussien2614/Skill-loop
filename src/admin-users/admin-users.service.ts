import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { z } from 'zod';
import { AdminActionsService } from '../admin-actions/admin-actions.service.js';
import { RefreshTokenService } from '../auth/refresh-token.service.js';
import { BookingsService } from '../bookings/bookings.service.js';
import { AppException } from '../common/app.exception.js';
import { pageOf, type Page } from '../common/pagination.js';
import { escapeLike } from '../services/services-search.service.js';
import { ServicesService } from '../services/services.service.js';
import { User } from '../users/user.entity.js';
import { UsersService } from '../users/users.service.js';
import {
  toTransaction,
  WalletHistoryService,
  type WalletTransactionResponse,
} from '../wallet/wallet-history.service.js';
import { WalletService } from '../wallet/wallet.service.js';
import {
  toAdminUserDetails,
  toAdminUserListItem,
  type AdminUserDetailsResponse,
  type AdminUserListItemResponse,
} from './admin-users.responses.js';
import type {
  AdminUsersQuery,
  PointsAdjustmentInput,
} from './admin-users.schemas.js';

const RECENT_TRANSACTIONS = 20;

/**
 * Members in the admin panel (SRS 14, ADM-05, ADM-06). Owns no table: each
 * change goes through the module that owns it (users, auth's refresh tokens,
 * bookings, wallet), in one transaction with its `admin_actions` row.
 */
@Injectable()
export class AdminUsersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly services: ServicesService,
    private readonly bookings: BookingsService,
    private readonly walletHistory: WalletHistoryService,
    private readonly wallet: WalletService,
    private readonly users: UsersService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly adminActions: AdminActionsService,
  ) {}

  /** GET /admin/users: `q` matches part of the name, email or phone. Newest first. */
  async list(query: AdminUsersQuery): Promise<Page<AdminUserListItemResponse>> {
    const qb = this.dataSource.getRepository(User).createQueryBuilder('user');
    if (query.q) {
      qb.andWhere(
        `(user.fullName ILIKE :q ESCAPE '\\' OR user.email ILIKE :q ESCAPE '\\' OR user.phone ILIKE :q ESCAPE '\\')`,
        { q: `%${escapeLike(query.q)}%` },
      );
    }
    if (query.status)
      qb.andWhere('user.status = :status', { status: query.status });
    if (query.role) qb.andWhere('user.role = :role', { role: query.role });
    const [rows, total] = await qb
      .orderBy('user.createdAt', 'DESC')
      .addOrderBy('user.id', 'DESC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize)
      .getManyAndCount();
    return pageOf(rows.map(toAdminUserListItem), total, query);
  }

  /** GET /admin/users/{id}: OpenAPI `AdminUserDetails`. */
  async details(userId: string): Promise<AdminUserDetailsResponse> {
    if (!z.uuid().safeParse(userId).success) throw notFound();
    const user = await this.dataSource
      .getRepository(User)
      .findOneBy({ id: userId });
    if (!user) throw notFound();
    const [activeServicesCount, bookings, recentTransactions] =
      await Promise.all([
        this.services.countActive(userId),
        this.bookings.countsFor(userId),
        this.walletHistory.recent(userId, RECENT_TRANSACTIONS),
      ]);
    return toAdminUserDetails(user, {
      activeServicesCount,
      bookingsAsReceiverCount: bookings.asReceiver,
      bookingsAsProviderCount: bookings.asProvider,
      recentTransactions,
    });
  }

  /**
   * POST /admin/users/{id}/suspend (ADM-05, SRS 9.5, FLOWS 18), in one
   * transaction: SUSPENDED with the reason, logged out everywhere (refresh
   * tokens revoked; access tokens already stop at the next request, since
   * JwtAuth reloads the member every time), PENDING bookings on both sides
   * CANCELLED with a full refund, and the log row. Services hide by
   * themselves (SRV-11). The other sides are emailed after commit.
   */
  async suspend(
    adminId: string,
    userId: string,
    reason: string,
  ): Promise<AdminUserDetailsResponse> {
    if (!z.uuid().safeParse(userId).success) throw notFound();
    const cancelled = await this.dataSource.transaction(async (manager) => {
      const user = await this.lockMember(manager, userId);
      if (user.role === 'ADMIN') {
        throw forbidden('Admins cannot be suspended');
      }
      if (user.status === 'SUSPENDED') {
        throw invalidState('This member is already suspended');
      }
      await this.users.setSuspension(manager, userId, {
        status: 'SUSPENDED',
        suspendedReason: reason,
        suspendedAt: new Date(),
      });
      await this.refreshTokens.revokeAllForUser(userId, manager);
      const bookingIds = await this.bookings.cancelPendingForSuspension(
        manager,
        userId,
        adminId,
      );
      await this.adminActions.log(manager, {
        adminId,
        action: 'USER_SUSPENDED',
        targetType: 'user',
        targetId: userId,
        details: { reason, cancelledBookingIds: bookingIds },
      });
      return bookingIds;
    });
    this.bookings.notifySuspensionCancels(cancelled, userId);
    return this.details(userId);
  }

  /** POST /admin/users/{id}/unsuspend: ACTIVE again; cancelled bookings stay cancelled. */
  async unsuspend(
    adminId: string,
    userId: string,
  ): Promise<AdminUserDetailsResponse> {
    if (!z.uuid().safeParse(userId).success) throw notFound();
    await this.dataSource.transaction(async (manager) => {
      const user = await this.lockMember(manager, userId);
      if (user.status !== 'SUSPENDED') {
        throw invalidState('This member is not suspended');
      }
      await this.users.setSuspension(manager, userId, {
        status: 'ACTIVE',
        suspendedReason: null,
        suspendedAt: null,
      });
      await this.adminActions.log(manager, {
        adminId,
        action: 'USER_UNSUSPENDED',
        targetType: 'user',
        targetId: userId,
        details: {
          suspendedReason: user.suspendedReason,
          suspendedAt: user.suspendedAt,
        },
      });
    });
    return this.details(userId);
  }

  /**
   * POST /admin/users/{id}/points-adjustment (ADM-06): an ADMIN_ADJUSTMENT
   * through WalletService.apply, which refuses a balance below 0 (422
   * INSUFFICIENT_POINTS with pointsNeeded). Suspended members can be
   * adjusted (chargebacks, PAY-R6); an admin's own balance can't.
   */
  async adjustPoints(
    adminId: string,
    userId: string,
    input: PointsAdjustmentInput,
  ): Promise<WalletTransactionResponse> {
    if (!z.uuid().safeParse(userId).success) throw notFound();
    if (userId === adminId) {
      throw forbidden('You cannot adjust your own points');
    }
    const transaction = await this.dataSource.transaction(async (manager) => {
      await this.lockMember(manager, userId);
      const row = await this.wallet.apply(manager, {
        userId,
        type: 'ADMIN_ADJUSTMENT',
        availableChange: input.amount,
        note: input.reason,
        createdBy: adminId,
      });
      await this.adminActions.log(manager, {
        adminId,
        action: 'POINTS_ADJUSTED',
        targetType: 'user',
        targetId: userId,
        details: {
          amount: input.amount,
          reason: input.reason,
          transactionId: row.id,
        },
      });
      return row;
    });
    return toTransaction(transaction);
  }

  /** The member's row, locked for the transaction; 404 when missing. */
  private async lockMember(
    manager: EntityManager,
    userId: string,
  ): Promise<User> {
    const user = await manager.getRepository(User).findOne({
      where: { id: userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!user) throw notFound();
    return user;
  }
}

function notFound(): AppException {
  return new AppException(
    HttpStatus.NOT_FOUND,
    'NOT_FOUND',
    'Member not found',
  );
}

function forbidden(message: string): AppException {
  return new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN', message);
}

function invalidState(message: string): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    'INVALID_STATE_TRANSITION',
    message,
  );
}
