import { Body, Controller, Get, Patch } from '@nestjs/common';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import { RequireAdmin } from '../auth/guards/index.js';
import {
  settingsUpdateSchema,
  type SettingsResponse,
  type SettingsUpdateInput,
} from './settings.schemas.js';
import { SettingsService } from './settings.service.js';

/** System settings in the admin panel (SRS 14, ADM-10, SRS 18). Admins only. */
@RequireAdmin()
@Controller('admin/settings')
export class AdminSettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  get(): Promise<SettingsResponse> {
    return this.settings.getAll();
  }

  @Patch()
  update(
    @CurrentAuthUser() admin: AuthUser,
    @Body({ schema: settingsUpdateSchema }) body: SettingsUpdateInput,
  ): Promise<SettingsResponse> {
    return this.settings.update(admin.id, body);
  }
}
