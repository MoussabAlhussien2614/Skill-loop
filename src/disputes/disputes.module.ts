import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminActionsModule } from '../admin-actions/admin-actions.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { MailModule } from '../mail/mail.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { StorageModule } from '../storage/storage.module.js';
import { AdminDisputesController } from './admin-disputes.controller.js';
import { AdminDisputesService } from './admin-disputes.service.js';
import { Dispute } from './dispute.entity.js';
import { DisputeNotifier } from './dispute-notifier.service.js';
import { DisputesController } from './disputes.controller.js';
import { DisputesService } from './disputes.service.js';
import { EvidenceService } from './evidence.service.js';

/**
 * Disputes (SRS 10, ADM-04). Depends on bookings (one way): the booking's
 * status, history and points change only through BookingTransitions.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([Dispute]),
    BookingsModule,
    StorageModule,
    SettingsModule,
    MailModule,
    NotificationsModule,
    AdminActionsModule,
  ],
  controllers: [DisputesController, AdminDisputesController],
  providers: [
    DisputesService,
    AdminDisputesService,
    EvidenceService,
    DisputeNotifier,
  ],
  exports: [AdminDisputesService],
})
export class DisputesModule {}
