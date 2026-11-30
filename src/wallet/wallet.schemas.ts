import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';
import type { WalletTransactionType } from './wallet-transaction.entity.js';

/** OpenAPI `TransactionType` (SRS 12.4). */
export const WALLET_TRANSACTION_TYPES = [
  'WELCOME_BONUS',
  'FIRST_SERVICE_BONUS',
  'VERIFIED_BADGE_BONUS',
  'PURCHASE',
  'BOOKING_HOLD',
  'BOOKING_REFUND',
  'BOOKING_PAYMENT',
  'BOOKING_EARNING',
  'DISPUTE_REFUND',
  'DISPUTE_EARNING',
  'ADMIN_ADJUSTMENT',
] as const satisfies readonly WalletTransactionType[];

/** GET /wallet/transactions. */
export const walletTransactionsSchema = pageQuerySchema.extend({
  type: z.enum(WALLET_TRANSACTION_TYPES).optional(),
});
export type WalletTransactionsQuery = z.infer<typeof walletTransactionsSchema>;
