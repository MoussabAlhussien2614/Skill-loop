import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import type { Page } from '../common/pagination.js';
import type {
  CreatePaymentResponse,
  PaymentResponse,
} from './payments.responses.js';
import {
  createPaymentSchema,
  myPaymentsQuerySchema,
  type CreatePaymentInput,
  type MyPaymentsQuery,
} from './payments.schemas.js';
import { PaymentsService } from './payments.service.js';

/**
 * Buying points, member side (SRS 12.7.6). Logged-in members; the verified
 * email + phone rule for buying (PAY-02) is checked in the service, as in
 * bookings. The webhook is PaymentWebhookController.
 */
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Permissions(Permission.PAYMENT_CREATE)
  @Post()
  create(
    @CurrentAuthUser() user: AuthUser,
    @Body({ schema: createPaymentSchema }) body: CreatePaymentInput,
  ): Promise<CreatePaymentResponse> {
    return this.payments.create(user.id, body);
  }

  @Permissions(Permission.PAYMENT_READ)
  @Get()
  listMine(
    @CurrentAuthUser() user: AuthUser,
    @Query({ schema: myPaymentsQuerySchema }) query: MyPaymentsQuery,
  ): Promise<Page<PaymentResponse>> {
    return this.payments.listMine(user.id, query);
  }

  @Permissions(Permission.PAYMENT_READ)
  @Get(':id')
  getMine(
    @CurrentAuthUser() user: AuthUser,
    @Param('id') id: string,
  ): Promise<PaymentResponse> {
    return this.payments.getMine(user.id, id);
  }
}
