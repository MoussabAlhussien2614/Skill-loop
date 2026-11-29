import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { CategoriesModule } from './categories/categories.module.js';
import { CoreModule } from './core/core.module.js';
import { PricingModule } from './pricing/pricing.module.js';

@Module({
  imports: [CoreModule, CategoriesModule, PricingModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule { }
