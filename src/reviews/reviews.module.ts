import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminActionsModule } from '../admin-actions/admin-actions.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { ServicesModule } from '../services/services.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { UsersModule } from '../users/users.module.js';
import { AdminReviewsController } from './admin-reviews.controller.js';
import { AdminReviewsService } from './admin-reviews.service.js';
import { RatingsService } from './ratings.service.js';
import { Review } from './review.entity.js';
import { ReviewsController } from './reviews.controller.js';
import { ReviewsService } from './reviews.service.js';

/**
 * Reviews and ratings (SRS 11, ADM-08). Depends on bookings (one way): it
 * reads the booking and its end time through BookingsService, and writes the
 * ratings through UsersService and ServicesService.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([Review]),
    BookingsModule,
    ServicesModule,
    UsersModule,
    SettingsModule,
    AdminActionsModule,
  ],
  controllers: [ReviewsController, AdminReviewsController],
  providers: [ReviewsService, AdminReviewsService, RatingsService],
})
export class ReviewsModule {}
