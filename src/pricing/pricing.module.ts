import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { PricingController } from './pricing.controller.js';
import { PricingService } from './pricing.service.js';

@Module({
  imports: [CategoriesModule, SettingsModule],
  controllers: [PricingController],
  providers: [PricingService],
  // The services module validates prices with it (SRV-R1).
  exports: [PricingService],
})
export class PricingModule {}
