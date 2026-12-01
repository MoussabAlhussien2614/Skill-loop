import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminAction } from './admin-action.entity.js';
import { AdminActionsService } from './admin-actions.service.js';

/** Owns `admin_actions` (ADM-11). Imports nothing else, so any module can use it. */
@Module({
  imports: [TypeOrmModule.forFeature([AdminAction])],
  providers: [AdminActionsService],
  exports: [AdminActionsService],
})
export class AdminActionsModule {}
