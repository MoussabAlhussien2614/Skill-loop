import { Injectable, Logger } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { MailService, type MailTemplate } from '../mail/mail.service.js';
import { sendSafely } from '../mail/send-safely.js';
import type { SettingKey } from '../settings/settings.defaults.js';
import { SettingsService } from '../settings/settings.service.js';
import { User } from '../users/user.entity.js';
import { GiftGrant, type GiftGrantType } from './gift-grant.entity.js';
import {
  GIFT_TRANSACTION_TYPES,
  type WalletTransactionType,
} from './wallet-transaction.entity.js';
import { WalletService } from './wallet.service.js';

/** Why a gift was not given. None of these is an error: the caller just carries on. */
export type GiftSkipReason =
  | 'USER_NOT_FOUND'
  | 'EMAIL_NOT_VERIFIED'
  | 'PHONE_REQUIRED'
  /** This account already received this gift. */
  | 'ALREADY_GRANTED'
  /** This phone number already received this gift on some account (WELCOME / FIRST_SERVICE only). */
  | 'PHONE_ALREADY_USED';

export type GiftOutcome =
  | { granted: true; points: number; transactionId: string }
  | { granted: false; reason: GiftSkipReason };

export interface GiftTotals {
  thisMonth: number;
  total: number;
}

/** A gift limited per account and per phone. */
interface PhoneGift {
  grantType: GiftGrantType;
  transactionType: WalletTransactionType;
  accountColumn: 'welcomeGrantedAt' | 'firstServiceBonusAt';
  pointsSetting: SettingKey & ('welcome_points' | 'gifts.first_service_points');
  email: MailTemplate;
}

const WELCOME: PhoneGift = {
  grantType: 'WELCOME',
  transactionType: 'WELCOME_BONUS',
  accountColumn: 'welcomeGrantedAt',
  pointsSetting: 'welcome_points',
  email: 'WELCOME_POINTS',
};

const FIRST_SERVICE: PhoneGift = {
  grantType: 'FIRST_SERVICE',
  transactionType: 'FIRST_SERVICE_BONUS',
  accountColumn: 'firstServiceBonusAt',
  pointsSetting: 'gifts.first_service_points',
  email: 'FIRST_SERVICE_POINTS',
};

/**
 * Gift points (SRS 3.5, 3.8). Each gift is given in one database transaction
 * with its balance change (WAL-R4) and is protected three times against a
 * double grant: the account column, the per-phone row in `gift_grants`
 * (UNIQUE(type, phone)) and the per-account index on `wallet_transactions`.
 */
@Injectable()
export class GiftsService {
  private readonly logger = new Logger(GiftsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly wallet: WalletService,
    private readonly settings: SettingsService,
    private readonly mail: MailService,
  ) {}

  /**
   * Welcome points (rule 3.5): 150 points once the account has a verified
   * email AND a phone. Once per account and once per phone number, forever.
   *
   * Auth calls it after its own transaction has committed:
   * - right after the email is verified (normal registration), and
   * - right after a phone is added or changed (Google registration).
   *
   * Safe to call any number of times, also concurrently: when the account is
   * not eligible (yet) it gives nothing and says why. Never throws for a
   * business reason. Emails the member when points were given.
   */
  async grantWelcomeIfEligible(userId: string): Promise<GiftOutcome> {
    return this.grantPhoneGift(userId, WELCOME);
  }

  /**
   * First published service bonus (rule 3.8): 80 points when a verified
   * member creates their first service. Once per account and once per phone.
   * The services module calls it after the service is saved. Safe to call
   * more than once (archive + create again gives nothing).
   */
  async grantFirstServiceIfEligible(userId: string): Promise<GiftOutcome> {
    return this.grantPhoneGift(userId, FIRST_SERVICE);
  }

  /**
   * Verified badge bonus (rule 3.8, VER-05, VER-R2): 100 points on the first
   * badge approval only. Runs inside the approval's transaction (`manager`),
   * so the badge and the bonus are saved together. No email here: the
   * "badge approved" email mentions the bonus.
   */
  async grantBadgeBonusIfEligible(
    manager: EntityManager,
    userId: string,
  ): Promise<GiftOutcome> {
    const user = await manager.getRepository(User).findOne({
      where: { id: userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!user) return skip('USER_NOT_FOUND');
    if (user.badgeBonusGrantedAt) return skip('ALREADY_GRANTED');

    const points = await this.settings.get('gifts.verified_badge_points');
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

  /** Gift points given, for the admin dashboard (`giftPointsGiven`). Month in UTC. */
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

  private async grantPhoneGift(
    userId: string,
    gift: PhoneGift,
  ): Promise<GiftOutcome> {
    const result = await this.dataSource.transaction(async (manager) => {
      // Locking the user row makes concurrent calls for one account run one after the other.
      const user = await manager.getRepository(User).findOne({
        where: { id: userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!user) return { outcome: skip('USER_NOT_FOUND') };
      if (!user.emailVerifiedAt) return { outcome: skip('EMAIL_NOT_VERIFIED') };
      if (!user.phone) return { outcome: skip('PHONE_REQUIRED') };
      if (user[gift.accountColumn]) return { outcome: skip('ALREADY_GRANTED') };

      const points = await this.settings.get(gift.pointsSetting);
      // ON CONFLICT DO NOTHING: a phone that already got this gift gives no row,
      // and the transaction stays usable (a plain unique violation would abort it).
      const inserted = await manager
        .createQueryBuilder()
        .insert()
        .into(GiftGrant)
        .values({ type: gift.grantType, phone: user.phone, userId, points })
        .orIgnore()
        .returning('id')
        .execute();
      if ((inserted.raw as unknown[]).length === 0)
        return { outcome: skip('PHONE_ALREADY_USED') };

      const transaction = await this.wallet.apply(manager, {
        userId,
        type: gift.transactionType,
        availableChange: points,
      });
      await manager.update(
        User,
        { id: userId },
        { [gift.accountColumn]: new Date() },
      );

      const outcome: GiftOutcome = {
        granted: true,
        points,
        transactionId: transaction.id,
      };
      return { outcome, user };
    });

    // Only after the commit: a rolled-back gift never sends an email.
    if (result.outcome.granted && result.user) {
      await sendSafely(
        this.mail,
        {
          to: result.user.email,
          language: result.user.language,
          template: gift.email,
          data: { points: result.outcome.points },
        },
        this.logger,
      );
    }
    return result.outcome;
  }
}

function skip(reason: GiftSkipReason): GiftOutcome {
  return { granted: false, reason };
}
