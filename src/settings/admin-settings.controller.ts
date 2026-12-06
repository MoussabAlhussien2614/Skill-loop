import { Body, Controller, Get, Patch } from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import {
  settingsUpdateSchema,
  type SettingsResponse,
  type SettingsUpdateInput,
} from './settings.schemas.js';
import { SettingsService } from './settings.service.js';

/** System settings in the admin panel (SRS 14, ADM-10, SRS 18). Admins only. */
@Controller('admin/settings')
export class AdminSettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Permissions(Permission.SETTINGS_READ)
  @Get()
  get(): Promise<SettingsResponse> {
    return this.settings.getAll();
  }

  @Permissions(Permission.SETTINGS_UPDATE)
  @Patch()
  update(
    @CurrentAuthUser() admin: AuthUser,
    @Body({ schema: settingsUpdateSchema }) body: SettingsUpdateInput,
  ): Promise<SettingsResponse> {
    return this.settings.update(admin.id, body);
  }
}
