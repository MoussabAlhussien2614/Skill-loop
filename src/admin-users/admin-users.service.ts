import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { BookingsService } from '../bookings/bookings.service.js';
import { AppException } from '../common/app.exception.js';
import { ServicesService } from '../services/services.service.js';
import { User } from '../users/user.entity.js';
import { WalletHistoryService } from '../wallet/wallet-history.service.js';
import {
  toAdminUserDetails,
  type AdminUserDetailsResponse,
} from './admin-users.responses.js';

const RECENT_TRANSACTIONS = 20;

/**
 * The admin's view of a member (SRS 14). Read-only and built by composition:
 * each counter comes from the module that owns its table (services,
 * bookings, wallet), so no table is read twice from outside.
 */
@Injectable()
export class AdminUsersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly services: ServicesService,
    private readonly bookings: BookingsService,
    private readonly wallet: WalletHistoryService,
  ) {}

  /** OpenAPI `AdminUserDetails`. Also ready for a future GET /admin/users/{id}. */
  async details(userId: string): Promise<AdminUserDetailsResponse> {
    if (!z.uuid().safeParse(userId).success) throw notFound();
    const user = await this.dataSource
      .getRepository(User)
      .findOneBy({ id: userId });
    if (!user) throw notFound();
    const [activeServicesCount, bookings, recentTransactions] =
      await Promise.all([
        this.services.countActive(userId),
        this.bookings.countsFor(userId),
        this.wallet.recent(userId, RECENT_TRANSACTIONS),
      ]);
    return toAdminUserDetails(user, {
      activeServicesCount,
      bookingsAsReceiverCount: bookings.asReceiver,
      bookingsAsProviderCount: bookings.asProvider,
      recentTransactions,
    });
  }
}

function notFound(): AppException {
  return new AppException(
    HttpStatus.NOT_FOUND,
    'NOT_FOUND',
    'Member not found',
  );
}
