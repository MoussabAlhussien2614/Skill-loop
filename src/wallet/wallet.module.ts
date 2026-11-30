import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SettingsModule } from '../settings/settings.module.js';
import { GiftGrant } from './gift-grant.entity.js';
import { GiftsService } from './gifts.service.js';
import { WalletTransaction } from './wallet-transaction.entity.js';
import { WalletController } from './wallet.controller.js';
import { WalletHistoryService } from './wallet-history.service.js';
import { WalletService } from './wallet.service.js';
import { WelcomeService } from './welcome.service.js';

/**
 * Balances, their history and gift points. `users` has no module that owns
 * its balance columns yet: they are changed only here, inside the caller's
 * database transaction (WAL-R4).
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([WalletTransaction, GiftGrant]),
    SettingsModule,
  ],
  controllers: [WalletController],
  providers: [
    WelcomeService,
    WalletService,
    GiftsService,
    WalletHistoryService,
  ],
  exports: [WelcomeService, WalletService, GiftsService, WalletHistoryService],
})
export class WalletModule {}
