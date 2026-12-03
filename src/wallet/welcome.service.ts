import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { SettingsService } from '../settings/settings.service.js';
import { User } from '../users/user.entity.js';
import { GiftGrant } from './gift-grant.entity.js';
import { WalletService } from './wallet.service.js';

@Injectable()
export class WelcomeService {
  constructor(
    private readonly settings: SettingsService,
    private readonly wallet: WalletService,
  ) {}

  /**
   * Gives the welcome points when the email is verified AND a phone exists AND the phone
   * never got them. Call it inside the caller's transaction (WAL-R4).
   * Returns the points granted, or null when nothing was granted.
   */
  async grantIfEligible(manager: EntityManager, userId: string): Promise<number | null> {
    const user = await manager.findOne(User, { where: { id: userId }, lock: { mode: 'pessimistic_write' } });
    if (!user?.emailVerifiedAt || !user.phone || user.welcomeGrantedAt) return null;

    const points = await this.settings.getNumber('welcome_points', manager);

    // gift_grants is unique on (type, phone): a phone that already got its gift inserts nothing.
    const inserted = await manager
      .createQueryBuilder()
      .insert()
      .into(GiftGrant)
      .values({ type: 'WELCOME', phone: user.phone, userId, points })
      .orIgnore()
      .returning('id')
      .execute();
    if ((inserted.raw as unknown[]).length === 0) return null;

    // WalletService is the only code that changes a balance (WAL-R3).
    await this.wallet.apply(manager, { userId, type: 'WELCOME_BONUS', availableChange: points });
    await manager.update(User, { id: userId }, { welcomeGrantedAt: new Date() });
    return points;
  }
}