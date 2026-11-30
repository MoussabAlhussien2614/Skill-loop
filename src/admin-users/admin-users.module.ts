import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module.js';
import { ServicesModule } from '../services/services.module.js';
import { VerificationModule } from '../verification/verification.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { AdminUsersController } from './admin-users.controller.js';
import { AdminUsersService } from './admin-users.service.js';

/**
 * Members in the admin panel (SRS 14). Today: remove-badge and the member
 * details it answers with. Owns no table; reads through the owning modules.
 */
@Module({
  imports: [VerificationModule, ServicesModule, BookingsModule, WalletModule],
  controllers: [AdminUsersController],
  providers: [AdminUsersService],
})
export class AdminUsersModule {}
