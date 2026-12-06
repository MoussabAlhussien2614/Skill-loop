import {
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  type RawBodyRequest,
} from '@nestjs/common';
import { Public } from '../auth/authorization.decorators.js';
import type { Request } from 'express';
import { PaymentsService } from './payments.service.js';

@Controller('payments')
export class PaymentWebhookController {
  constructor(private readonly payments: PaymentsService) {}

  /**
   * Called by the payment gateway, not the app: no login, checked by its
   * signature on the raw body instead (PAY-R3). The app must be created with
   * `{ rawBody: true }` (main.ts).
   */
  @Public()
  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  async webhook(@Req() req: RawBodyRequest<Request>): Promise<void> {
    await this.payments.handleWebhook(req.rawBody, req.headers);
  }
}
