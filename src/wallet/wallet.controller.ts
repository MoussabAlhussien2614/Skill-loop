import { Controller, Get, Query } from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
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

  @Permissions(Permission.WALLET_READ)
  @Get()
  balance(@CurrentAuthUser() user: AuthUser): Promise<WalletResponse> {
    return this.history.balance(user.id);
  }

  @Permissions(Permission.WALLET_TRANSACTIONS_READ)
  @Get('transactions')
  transactions(
    @CurrentAuthUser() user: AuthUser,
    @Query({ schema: walletTransactionsSchema }) query: WalletTransactionsQuery,
  ): Promise<Page<WalletTransactionResponse>> {
    return this.history.transactions(user.id, query);
  }
}
