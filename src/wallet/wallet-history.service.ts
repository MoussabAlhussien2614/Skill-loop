import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppException } from '../common/app.exception.js';
import { pageOf, skipTake, type Page } from '../common/pagination.js';
import { User } from '../users/user.entity.js';
import {
  WalletTransaction,
  type WalletTransactionType,
} from './wallet-transaction.entity.js';
import type { WalletTransactionsQuery } from './wallet.schemas.js';

/** OpenAPI `Wallet` (SRS 12.2). */
export interface WalletResponse {
  pointsAvailable: number;
  pointsHeld: number;
}

/** OpenAPI `WalletTransaction` (SRS 12.3). `createdBy` stays internal. */
export interface WalletTransactionResponse {
  id: string;
  type: WalletTransactionType;
  availableChange: number;
  heldChange: number;
  availableAfter: number;
  heldAfter: number;
  bookingId: string | null;
  paymentId: string | null;
  note: string | null;
  createdAt: Date;
}

/** The member's balance and history (SRS 12.5). Read-only: WalletService is the only writer. */
@Injectable()
export class WalletHistoryService {
  constructor(private readonly dataSource: DataSource) {}

  /** GET /wallet (WAL-01). */
  async balance(userId: string): Promise<WalletResponse> {
    const user = await this.dataSource.getRepository(User).findOne({
      select: { id: true, pointsAvailable: true, pointsHeld: true },
      where: { id: userId },
    });
    if (!user) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        'Login required',
      );
    }
    return {
      pointsAvailable: user.pointsAvailable,
      pointsHeld: user.pointsHeld,
    };
  }

  /** GET /wallet/transactions (WAL-02): newest first. */
  async transactions(
    userId: string,
    query: WalletTransactionsQuery,
  ): Promise<Page<WalletTransactionResponse>> {
    const [rows, total] = await this.dataSource
      .getRepository(WalletTransaction)
      .findAndCount({
        where: { userId, ...(query.type ? { type: query.type } : {}) },
        order: { createdAt: 'DESC', id: 'DESC' },
        ...skipTake(query),
      });
    return pageOf(rows.map(toTransaction), total, query);
  }

  /** Reconstruct circulation only when the ledger reconciles to every account from zero. */
  async circulationAt(
    ends: readonly string[],
  ): Promise<{ current: number; history: Array<number | null> }> {
    const rows = await this.dataSource.query<
      Array<{ current: string; value: string | null }>
    >(
      `WITH ledger AS (
         SELECT user_id, created_at, available_after, held_after, available_change, held_change,
                sum(available_change) OVER account AS running_available,
                sum(held_change) OVER account AS running_held
         FROM wallet_transactions
         WINDOW account AS (PARTITION BY user_id ORDER BY created_at, id ROWS UNBOUNDED PRECEDING)
       ), accounts AS (
         SELECT user_id, sum(available_change) AS available, sum(held_change) AS held,
                bool_and(available_after = running_available AND held_after = running_held) AS complete
         FROM ledger
         GROUP BY user_id
       ), balance AS (
         SELECT coalesce(sum(u.points_available::bigint + u.points_held), 0) AS current,
                coalesce(bool_and(coalesce(a.complete, true)
                  AND u.points_available = coalesce(a.available, 0)
                  AND u.points_held = coalesce(a.held, 0)), true) AS reliable
         FROM users u LEFT JOIN accounts a ON a.user_id = u.id
       ), timeline AS (
         SELECT created_at AS at, available_change::bigint + held_change AS movement, NULL::bigint AS ordinal
         FROM ledger
         WHERE (SELECT reliable FROM balance)
         UNION ALL
         SELECT ends_at, 0, ordinal
         FROM unnest($1::timestamptz[]) WITH ORDINALITY AS point(ends_at, ordinal)
       ), totals AS (
         -- A cutoff sorts before wallet movements at the exact same instant.
         SELECT ordinal, sum(movement) OVER (ORDER BY at, ordinal NULLS LAST ROWS UNBOUNDED PRECEDING) AS value
         FROM timeline
       )
       SELECT balance.current, CASE WHEN balance.reliable THEN totals.value END AS value
       FROM totals CROSS JOIN balance
       WHERE ordinal IS NOT NULL
       ORDER BY ordinal`,
      [ends],
    );
    return {
      current: Number(rows[0].current),
      history: rows.map(({ value }) => (value === null ? null : Number(value))),
    };
  }

  /** The member's last transactions, newest first (admin member details). */
  async recent(
    userId: string,
    limit: number,
  ): Promise<WalletTransactionResponse[]> {
    const rows = await this.dataSource.getRepository(WalletTransaction).find({
      where: { userId },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: limit,
    });
    return rows.map(toTransaction);
  }
}

export function toTransaction(
  row: WalletTransaction,
): WalletTransactionResponse {
  return {
    id: row.id,
    type: row.type,
    availableChange: row.availableChange,
    heldChange: row.heldChange,
    availableAfter: row.availableAfter,
    heldAfter: row.heldAfter,
    bookingId: row.bookingId,
    paymentId: row.paymentId,
    note: row.note,
    createdAt: row.createdAt,
  };
}
