import { Controller, Get, Query } from '@nestjs/common';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import type { Page } from '../common/pagination.js';
import {
  WalletHistoryService,
  type WalletResponse,
  type WalletTransactionResponse,
} from './wallet-history.service.js';
import {
  walletTransactionsSchema,
  type WalletTransactionsQuery,
} from './wallet.schemas.js';

/** SRS 12.5: logged-in member only (the global guard). */
@Controller('wallet')
export class WalletController {
  constructor(private readonly history: WalletHistoryService) {}

  @Get()
  balance(@CurrentAuthUser() user: AuthUser): Promise<WalletResponse> {
    return this.history.balance(user.id);
  }

  @Get('transactions')
  transactions(
    @CurrentAuthUser() user: AuthUser,
    @Query({ schema: walletTransactionsSchema }) query: WalletTransactionsQuery,
  ): Promise<Page<WalletTransactionResponse>> {
    return this.history.transactions(user.id, query);
  }
}
