import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminActionsModule } from '../admin-actions/admin-actions.module.js';
import { CategoriesModule } from '../categories/categories.module.js';
import { MailModule } from '../mail/mail.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { AdminServicesController } from './admin-services.controller.js';
import { AdminServicesService } from './admin-services.service.js';
import { MyServicesController } from './my-services.controller.js';
import { Service } from './service.entity.js';
import { ServicesController } from './services.controller.js';
import { ServicesSearchService } from './services-search.service.js';
import { ServicesService } from './services.service.js';

/**
 * Services (SRS 7), search (8.2) and the admin's services (ADM-07). Bookings
 * read services through ServicesService.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([Service]),
    CategoriesModule,
    PricingModule,
    SettingsModule,
    WalletModule,
    MailModule,
    NotificationsModule,
    AdminActionsModule,
  ],
  controllers: [
    ServicesController,
    MyServicesController,
    AdminServicesController,
  ],
  providers: [ServicesService, ServicesSearchService, AdminServicesService],
  exports: [ServicesService, AdminServicesService],
})
export class ServicesModule {}
