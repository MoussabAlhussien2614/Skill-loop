import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { CategoriesModule } from './categories/categories.module.js';
import { CoreModule } from './core/core.module.js';
import { PricingModule } from './pricing/pricing.module.js';
import { AuthModule } from './auth/auth.module.js';
import { MailModule } from './mail/mail.module.js';

@Module({
  imports: [CoreModule, AuthModule, MailModule, CategoriesModule, PricingModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
