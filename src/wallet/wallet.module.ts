import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SettingsModule } from '../settings/settings.module.js';
import { GiftGrant } from './gift-grant.entity.js';
import { GiftsService } from './gifts.service.js';
import { WalletTransaction } from './wallet-transaction.entity.js';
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
  providers: [WelcomeService, WalletService, GiftsService],
  exports: [WelcomeService, WalletService, GiftsService],
})
export class WalletModule {}
