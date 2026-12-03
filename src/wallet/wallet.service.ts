import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { User } from '../users/user.entity.js';
import {
  WalletTransaction,
  type WalletTransactionType,
} from './wallet-transaction.entity.js';
import { insufficientPoints } from './wallet.errors.js';

export interface BalanceChange {
  userId: string;
  type: WalletTransactionType;
  /** + adds to the available balance, − takes from it. */
  availableChange: number;
  heldChange?: number;
  bookingId?: string | null;
  /** For PURCHASE (unique per payment). */
  paymentId?: string | null;
  note?: string | null;
  /** The admin, for ADMIN_ADJUSTMENT. */
  createdBy?: string | null;
}

/**
 * The only code that changes a balance. Each change updates `users` and
 * writes its `wallet_transactions` row in the caller's database transaction
 * (WAL-R3, WAL-R4), so both are saved or neither is.
 */
@Injectable()
export class WalletService {
  async apply(
    manager: EntityManager,
    change: BalanceChange,
  ): Promise<WalletTransaction> {
    if (!manager.queryRunner?.isTransactionActive) {
      throw new Error(
        'WalletService.apply must run inside a database transaction (WAL-R4)',
      );
    }
    const heldChange = change.heldChange ?? 0;
    if (
      !Number.isInteger(change.availableChange) ||
      !Number.isInteger(heldChange)
    ) {
      throw new Error('Points are always integers (WAL-R1)');
    }

    // One statement: the row lock it takes orders concurrent changes for the
    // same user, and the WHERE keeps both balances >= 0 (WAL-R2).
    const result = await manager
      .createQueryBuilder()
      .update(User)
      .set({
        pointsAvailable: () => '"points_available" + :availableChange',
        pointsHeld: () => '"points_held" + :heldChange',
      })
      .where('"id" = :userId')
      .andWhere('"points_available" + :availableChange >= 0')
      .andWhere('"points_held" + :heldChange >= 0')
      .setParameters({
        userId: change.userId,
        availableChange: change.availableChange,
        heldChange,
      })
      // A string, not an array: TypeORM silently drops array items that aren't entity properties.
      .returning('"points_available", "points_held"')
      .execute();

    const row = (
      result.raw as Array<{ points_available: number; points_held: number }>
    )[0];
    if (!row) throw await this.whyNotApplied(manager, change, heldChange);

    return manager.getRepository(WalletTransaction).save(
      manager.getRepository(WalletTransaction).create({
        userId: change.userId,
        type: change.type,
        availableChange: change.availableChange,
        heldChange,
        availableAfter: row.points_available,
        heldAfter: row.points_held,
        bookingId: change.bookingId ?? null,
        paymentId: change.paymentId ?? null,
        note: change.note ?? null,
        createdBy: change.createdBy ?? null,
      }),
    );
  }

  private async whyNotApplied(
    manager: EntityManager,
    change: BalanceChange,
    heldChange: number,
  ): Promise<Error> {
    const user = await manager.getRepository(User).findOne({
      select: { id: true, pointsAvailable: true, pointsHeld: true },
      where: { id: change.userId },
    });
    if (!user)
      return new Error(`Wallet change for a missing user ${change.userId}`);
    if (user.pointsAvailable + change.availableChange < 0) {
      return insufficientPoints(
        -(user.pointsAvailable + change.availableChange),
      );
    }
    // Held points only move with their booking: going below 0 is a bug, not a user error.
    return new Error(
      `Held balance would go below 0 for user ${change.userId} (${user.pointsHeld} ${heldChange})`,
    );
  }
}
