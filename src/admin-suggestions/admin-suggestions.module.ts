import { Module } from '@nestjs/common';
import { AdminActionsModule } from '../admin-actions/admin-actions.module.js';
import { CategoriesModule } from '../categories/categories.module.js';
import { MailModule } from '../mail/mail.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ProfileModule } from '../profile/profile.module.js';
import { ServicesModule } from '../services/services.module.js';
import { AdminSuggestionsController } from './admin-suggestions.controller.js';
import { AdminSuggestionsService } from './admin-suggestions.service.js';

/**
 * Category suggestion decisions (ADM-03, CAT-05). Owns no table: it moves
 * services through ServicesModule and profile categories through
 * ProfileModule, and decides through CategoriesModule, which can't import
 * them that way round (both already import categories).
 */
@Module({
  imports: [
    CategoriesModule,
    ServicesModule,
    ProfileModule,
    AdminActionsModule,
    MailModule,
    NotificationsModule,
  ],
  controllers: [AdminSuggestionsController],
  providers: [AdminSuggestionsService],
})
export class AdminSuggestionsModule {}
