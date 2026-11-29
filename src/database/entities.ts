import { EmailToken } from '../auth/email-token.entity.js';
import { RefreshToken } from '../auth/refresh-token.entity.js';
import { Category } from '../categories/category.entity.js';
import { User } from '../users/user.entity.js';
import { WalletTransaction } from '../wallet/wallet-transaction.entity.js';
import { GiftGrant } from '../wallet/gift-grant.entity.js';
import { Setting } from '../settings/setting.entity.js';

export const entities: Array<new () => object> = [
  User,
  RefreshToken,
  EmailToken,
  GiftGrant,
  WalletTransaction,
  Category,
  Setting,
];
