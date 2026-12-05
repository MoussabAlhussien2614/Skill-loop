import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MailModule } from '../mail/mail.module.js';
import { ServicesModule } from '../services/services.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { UsersModule } from '../users/users.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { AdminBookingsController } from './admin-bookings.controller.js';
import { BookingEvent } from './booking-event.entity.js';
import { BookingNotifications } from './booking-notifications.service.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { Booking } from './booking.entity.js';
import { BookingNotifier } from './booking-notifier.service.js';
import { BookingTransitions } from './booking-transitions.service.js';
import { BookingsController } from './bookings.controller.js';
import { BookingsJobsService } from './bookings-jobs.service.js';
import { BookingsJobs } from './bookings.jobs.js';
import { BookingsService } from './bookings.service.js';

/** Bookings (SRS 9): endpoints, the point moves through WalletService, emails and the 9.9 jobs. */
@Module({
  imports: [
    TypeOrmModule.forFeature([Booking, BookingEvent]),
    ServicesModule,
    WalletModule,
    SettingsModule,
    UsersModule,
    MailModule,
    NotificationsModule,
  ],
  controllers: [BookingsController, AdminBookingsController],
  providers: [
    BookingsService,
    BookingTransitions,
    BookingNotifier,
    BookingNotifications,
    BookingsJobsService,
    BookingsJobs,
  ],
  // Disputes change bookings only through BookingTransitions (status + history + points).
  exports: [BookingsService, BookingTransitions],
})
export class BookingsModule {}
