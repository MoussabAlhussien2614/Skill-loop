import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { SettingsService } from '../settings/settings.service.js';
import { User } from '../users/user.entity.js';
import { GiftGrant } from './gift-grant.entity.js';
import { GIFT_TRANSACTION_TYPES } from './wallet-transaction.entity.js';
import { WalletService } from './wallet.service.js';

/** Why a gift was not given. None of these is an error: the caller just carries on. */
export type GiftSkipReason =
  | 'USER_NOT_FOUND'
  | 'EMAIL_NOT_VERIFIED'
  | 'PHONE_REQUIRED'
  /** This account already received this gift. */
  | 'ALREADY_GRANTED'
  /** This phone number already received this gift on some account. */
  | 'PHONE_ALREADY_USED';

export type GiftOutcome =
  | { granted: true; points: number; transactionId: string }
  | { granted: false; reason: GiftSkipReason };

export interface GiftTotals {
  thisMonth: number;
  total: number;
}

/**
 * The first-service and verified-badge gifts (SRS 3.8). The welcome gift is
 * WelcomeService (called by auth). Like it, these run inside the caller's
 * database transaction, so the gift and the action that earned it are saved
 * together (WAL-R4); the caller sends the email after its commit.
 */
@Injectable()
export class GiftsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly wallet: WalletService,
    private readonly settings: SettingsService,
  ) {}

  /**
   * First published service bonus (rule 3.8, SRV-12): 80 points when a
   * verified member creates their first service. Once per account
   * (`first_service_bonus_at`) and once per phone (`gift_grants`). Archiving
   * and creating again gives nothing. Safe to call more than once.
   */
  async grantFirstServiceIfEligible(
    manager: EntityManager,
    userId: string,
  ): Promise<GiftOutcome> {
    const user = await this.lockUser(manager, userId);
    if (!user) return skip('USER_NOT_FOUND');
    if (!user.emailVerifiedAt) return skip('EMAIL_NOT_VERIFIED');
    if (!user.phone) return skip('PHONE_REQUIRED');
    if (user.firstServiceBonusAt) return skip('ALREADY_GRANTED');

    const points = await this.settings.getNumber(
      'gifts.first_service_points',
      manager,
    );
    // ON CONFLICT DO NOTHING: a phone that already got this gift inserts no row,
    // and the transaction stays usable (a plain unique violation would abort it).
    const inserted = await manager
      .createQueryBuilder()
      .insert()
      .into(GiftGrant)
      .values({ type: 'FIRST_SERVICE', phone: user.phone, userId, points })
      .orIgnore()
      .returning('id')
      .execute();
    if ((inserted.raw as unknown[]).length === 0)
      return skip('PHONE_ALREADY_USED');

    const transaction = await this.wallet.apply(manager, {
      userId,
      type: 'FIRST_SERVICE_BONUS',
      availableChange: points,
    });
    await manager.update(
      User,
      { id: userId },
      { firstServiceBonusAt: new Date() },
    );
    return { granted: true, points, transactionId: transaction.id };
  }

  /**
   * Verified badge bonus (rule 3.8, VER-05, VER-R2): 100 points on the first
   * badge approval only (`badge_bonus_granted_at`), never again after a removal.
   */
  async grantBadgeBonusIfEligible(
    manager: EntityManager,
    userId: string,
  ): Promise<GiftOutcome> {
    const user = await this.lockUser(manager, userId);
    if (!user) return skip('USER_NOT_FOUND');
    if (user.badgeBonusGrantedAt) return skip('ALREADY_GRANTED');

    const points = await this.settings.getNumber(
      'gifts.verified_badge_points',
      manager,
    );
    const transaction = await this.wallet.apply(manager, {
      userId,
      type: 'VERIFIED_BADGE_BONUS',
      availableChange: points,
    });
    await manager.update(
      User,
      { id: userId },
      { badgeBonusGrantedAt: new Date() },
    );
    return { granted: true, points, transactionId: transaction.id };
  }

  /** Gift points given (welcome + first service + badge), for the admin dashboard. Month in UTC. */
  async totals(now: Date = new Date()): Promise<GiftTotals> {
    const monthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    );
    const [row] = (await this.dataSource.query(
      `SELECT COALESCE(SUM("available_change"), 0)::int AS "total",
              COALESCE(SUM("available_change") FILTER (WHERE "created_at" >= $2), 0)::int AS "thisMonth"
         FROM "wallet_transactions"
        WHERE "type" = ANY($1)`,
      [GIFT_TRANSACTION_TYPES, monthStart],
    )) as GiftTotals[];
    return { thisMonth: row.thisMonth, total: row.total };
  }

  /** Locking the member's row makes concurrent calls for one account run one after the other. */
  private lockUser(
    manager: EntityManager,
    userId: string,
  ): Promise<User | null> {
    return manager.getRepository(User).findOne({
      where: { id: userId },
      lock: { mode: 'pessimistic_write' },
    });
  }
}

function skip(reason: GiftSkipReason): GiftOutcome {
  return { granted: false, reason };
}
