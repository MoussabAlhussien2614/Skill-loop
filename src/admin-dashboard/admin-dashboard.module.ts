import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module.js';
import { CategoriesModule } from '../categories/categories.module.js';
import { DisputesModule } from '../disputes/disputes.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { ServicesModule } from '../services/services.module.js';
import { VerificationModule } from '../verification/verification.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { AdminDashboardController } from './admin-dashboard.controller.js';
import { AdminDashboardService } from './admin-dashboard.service.js';

/**
 * The admin dashboard (ADM-01). Owns no table and changes nothing: it asks
 * each owning module for its numbers (and reads `users` for the member counts).
 */
@Module({
  imports: [
    ServicesModule,
    BookingsModule,
    DisputesModule,
    CategoriesModule,
    VerificationModule,
    WalletModule,
    PaymentsModule,
  ],
  controllers: [AdminDashboardController],
  providers: [AdminDashboardService],
})
export class AdminDashboardModule {}
