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

  /** Dashboard `pointsInCirculation` (ADM-01): available + held points of every account. */
  async pointsInCirculation(): Promise<number> {
    const [row] = (await this.dataSource.query(
      `SELECT COALESCE(SUM("points_available" + "points_held"), 0)::bigint AS "total" FROM "users"`,
    )) as Array<{ total: string }>;
    return Number(row.total);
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
