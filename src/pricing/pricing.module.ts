import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module.js';
import { PricingController } from './pricing.controller.js';
import { PricingService } from './pricing.service.js';

@Module({
  imports: [CategoriesModule],
  controllers: [PricingController],
  providers: [PricingService],
})
export class PricingModule {}
