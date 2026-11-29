import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MailModule } from '../mail/mail.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { GiftGrant } from './gift-grant.entity.js';
import { GiftsService } from './gifts.service.js';
import { WalletTransaction } from './wallet-transaction.entity.js';
import { WalletService } from './wallet.service.js';

/**
 * Balances, their history and gift points. Note: `users` has no module of its
 * own yet; this module writes only the balance and gift columns of `users`,
 * always through WalletService / GiftsService.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([WalletTransaction, GiftGrant]),
    SettingsModule,
    MailModule,
  ],
  providers: [WalletService, GiftsService],
  exports: [WalletService, GiftsService],
})
export class WalletModule {}
