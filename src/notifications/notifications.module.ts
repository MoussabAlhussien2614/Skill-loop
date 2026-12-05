import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SettingsModule } from '../settings/settings.module.js';
import { Notification } from './notification.entity.js';
import { NotificationsCleanupJob } from './notifications-cleanup.job.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Notification]), SettingsModule],
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationsCleanupJob],
  exports: [NotificationsService],
})
export class NotificationsModule {}
