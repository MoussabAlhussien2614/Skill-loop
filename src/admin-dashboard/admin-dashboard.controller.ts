import { Controller, Get } from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import {
  AdminDashboardService,
  type AdminDashboardResponse,
} from './admin-dashboard.service.js';

/** The admin dashboard (SRS 14, ADM-01). Admins only. */
@Controller('admin/dashboard')
export class AdminDashboardController {
  constructor(private readonly dashboard: AdminDashboardService) {}

  @Permissions(Permission.DASHBOARD_READ)
  @Get()
  get(): Promise<AdminDashboardResponse> {
    return this.dashboard.get();
  }
}
