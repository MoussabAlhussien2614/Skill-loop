import { Module } from '@nestjs/common';
import { AdminActionsModule } from '../admin-actions/admin-actions.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { ServicesModule } from '../services/services.module.js';
import { UsersModule } from '../users/users.module.js';
import { VerificationModule } from '../verification/verification.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { AdminUsersController } from './admin-users.controller.js';
import { AdminUsersService } from './admin-users.service.js';

/**
 * Members in the admin panel (SRS 14, ADM-05, ADM-06): search, details,
 * suspend / unsuspend, points adjustment, remove-badge. Owns no table; every
 * change goes through the owning module (users, auth's RefreshTokenService,
 * bookings, wallet, verification) and is logged in admin_actions.
 */
@Module({
  imports: [
    VerificationModule,
    ServicesModule,
    BookingsModule,
    WalletModule,
    UsersModule,
    AuthModule,
    AdminActionsModule,
  ],
  controllers: [AdminUsersController],
  providers: [AdminUsersService],
})
export class AdminUsersModule {}
