import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CategoriesModule } from '../categories/categories.module.js';
import { MailModule } from '../mail/mail.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { MyServicesController } from './my-services.controller.js';
import { Service } from './service.entity.js';
import { ServicesController } from './services.controller.js';
import { ServicesSearchService } from './services-search.service.js';
import { ServicesService } from './services.service.js';

/** Services (SRS 7) and search (8.2). Bookings will read services through ServicesService. */
@Module({
  imports: [
    TypeOrmModule.forFeature([Service]),
    CategoriesModule,
    PricingModule,
    SettingsModule,
    WalletModule,
    MailModule,
  ],
  controllers: [ServicesController, MyServicesController],
  providers: [ServicesService, ServicesSearchService],
  exports: [ServicesService],
})
export class ServicesModule {}
