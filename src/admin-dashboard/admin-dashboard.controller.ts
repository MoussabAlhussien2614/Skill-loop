import { Controller, Get } from '@nestjs/common';
import { RequireAdmin } from '../auth/guards/index.js';
import {
  AdminDashboardService,
  type AdminDashboardResponse,
} from './admin-dashboard.service.js';

/** The admin dashboard (SRS 14, ADM-01). Admins only. */
@RequireAdmin()
@Controller('admin/dashboard')
export class AdminDashboardController {
  constructor(private readonly dashboard: AdminDashboardService) {}

  @Get()
  get(): Promise<AdminDashboardResponse> {
    return this.dashboard.get();
  }
}
