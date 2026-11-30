import { Controller, Get, Param, Query } from '@nestjs/common';
import { RequireAdmin } from '../auth/guards/index.js';
import type { Page } from '../common/pagination.js';
import type { AdminPaymentResponse } from './payments.responses.js';
import {
  adminPaymentsQuerySchema,
  type AdminPaymentsQuery,
} from './payments.schemas.js';
import { PaymentsService } from './payments.service.js';

/** All payments in the admin panel (SRS 14, ADM-13). Admins only. */
@RequireAdmin()
@Controller('admin/payments')
export class AdminPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  list(
    @Query({ schema: adminPaymentsQuerySchema }) query: AdminPaymentsQuery,
  ): Promise<Page<AdminPaymentResponse>> {
    return this.payments.adminList(query);
  }

  @Get(':id')
  get(@Param('id') id: string): Promise<AdminPaymentResponse> {
    return this.payments.adminGet(id);
  }
}
