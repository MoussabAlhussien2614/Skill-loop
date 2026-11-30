import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { MatchesController } from './matches.controller.js';
import { MatchingService } from './matching.service.js';

/**
 * Matching (SRS 8.3). Owns no table: one read-only query over services,
 * users, categories and bookings (the second read-only exception to "one
 * module owns each table", see HANDOFF). Not inside ServicesModule, because
 * BookingsModule imports ServicesModule and the reverse would be a cycle.
 */
@Module({
  imports: [CategoriesModule, SettingsModule],
  controllers: [MatchesController],
  providers: [MatchingService],
})
export class MatchingModule {}
