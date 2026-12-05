import {
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import { resolveLanguage } from '../common/language.js';
import {
  listNotificationsSchema,
  type ListNotificationsQuery,
} from './notifications.schemas.js';
import { NotificationsService } from './notifications.service.js';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(
    @CurrentAuthUser() user: AuthUser,
    @Query({ schema: listNotificationsSchema }) query: ListNotificationsQuery,
    @Headers('accept-language') language?: string,
  ) {
    return this.notifications.list(user.id, query, resolveLanguage(language));
  }

  @Get('unread-count')
  async count(@CurrentAuthUser() user: AuthUser) {
    return { unreadCount: await this.notifications.countUnread(user.id) };
  }

  @Post('read-all')
  @HttpCode(200)
  async readAll(@CurrentAuthUser() user: AuthUser) {
    return { updated: await this.notifications.readAll(user.id) };
  }

  @Post(':id/read')
  @HttpCode(200)
  read(
    @CurrentAuthUser() user: AuthUser,
    @Param('id') id: string,
    @Headers('accept-language') language?: string,
  ) {
    return this.notifications.read(user.id, id, resolveLanguage(language));
  }
}
