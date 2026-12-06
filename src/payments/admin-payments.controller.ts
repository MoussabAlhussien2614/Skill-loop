import { Controller, Get, Param, Query } from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import type { Page } from '../common/pagination.js';
import type { AdminPaymentResponse } from './payments.responses.js';
import {
  adminPaymentsQuerySchema,
  type AdminPaymentsQuery,
} from './payments.schemas.js';
import { PaymentsService } from './payments.service.js';

/** All payments in the admin panel (SRS 14, ADM-13). Admins only. */
@Controller('admin/payments')
export class AdminPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Permissions(Permission.PAYMENT_READ_ANY)
  @Get()
  list(
    @Query({ schema: adminPaymentsQuerySchema }) query: AdminPaymentsQuery,
  ): Promise<Page<AdminPaymentResponse>> {
    return this.payments.adminList(query);
  }

  @Permissions(Permission.PAYMENT_READ_ANY)
  @Get(':id')
  get(@Param('id') id: string): Promise<AdminPaymentResponse> {
    return this.payments.adminGet(id);
  }
}
