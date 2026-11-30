import {
  Controller,
  Get,
  Header,
  HttpStatus,
  Param,
  Post,
  Redirect,
} from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import { AppException } from '../../common/app.exception.js';
import type { Env } from '../../config/env.validation.js';
import {
  FAKE_SIGNATURE_HEADER,
  FakePaymentGateway,
  type FakeWebhookBody,
} from '../gateway/fake-payment-gateway.js';
import { PaymentsService, type CheckoutView } from '../payments.service.js';

const referenceSchema = z.string().regex(/^fake_[0-9a-f-]{36}$/);

/**
 * DEVELOPMENT ONLY: the fake gateway's hosted checkout page. Registered only
 * when PAYMENT_FAKE_GATEWAY=true outside production (see AppModule), so in
 * production these routes don't exist. "Pay" and "Fail" send a webhook signed
 * exactly like a gateway would, through the real webhook code.
 */
@Public()
@Controller('dev/fake-checkout')
export class FakeCheckoutController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Get(':reference')
  @Header('Content-Type', 'text/html; charset=utf-8')
  async page(
    @Param('reference', { schema: referenceSchema }) reference: string,
  ): Promise<string> {
    return renderPage(await this.view(reference));
  }

  @Post(':reference/pay')
  @Redirect()
  async pay(
    @Param('reference', { schema: referenceSchema }) reference: string,
  ) {
    return this.confirm(reference, 'paid');
  }

  @Post(':reference/fail')
  @Redirect()
  async fail(
    @Param('reference', { schema: referenceSchema }) reference: string,
  ) {
    return this.confirm(reference, 'failed');
  }

  private async confirm(reference: string, status: FakeWebhookBody['status']) {
    const view = await this.view(reference);
    const body: FakeWebhookBody = {
      reference,
      paymentId: view.paymentId,
      status,
      amountCents: view.priceCents,
      currency: view.currency,
      failureReason:
        status === 'failed' ? 'Card declined (fake gateway)' : null,
    };
    const raw = Buffer.from(JSON.stringify(body));
    const secret =
      this.config.get('PAYMENT_WEBHOOK_SECRET', { infer: true }) ?? '';
    await this.payments.handleWebhook(raw, {
      [FAKE_SIGNATURE_HEADER]: FakePaymentGateway.sign(secret, raw),
    });
    return { url: view.returnUrl, statusCode: HttpStatus.SEE_OTHER };
  }

  private async view(reference: string): Promise<CheckoutView> {
    const view = await this.payments.checkoutView(reference);
    if (!view)
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'NOT_FOUND',
        'Payment not found',
      );
    return view;
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function renderPage(view: CheckoutView): string {
  const amount = `${(view.priceCents / 100).toFixed(2)} ${escapeHtml(view.currency)}`;
  const ref = escapeHtml(view.reference);
  const open = view.status === 'PENDING';
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fake checkout</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 420px; margin: 48px auto; padding: 0 16px; }
  .note { background: #fff3cd; padding: 8px 12px; border-radius: 6px; }
  button { font-size: 16px; padding: 10px 18px; margin-right: 8px; cursor: pointer; }
</style></head>
<body>
  <p class="note">Development only: no real money moves.</p>
  <h1>${view.points} points</h1>
  <p>Amount: <strong>${amount}</strong><br>Status: ${escapeHtml(view.status)}<br>Reference: <code>${ref}</code></p>
  ${
    open
      ? `<form method="post" action="${ref}/pay" style="display:inline"><button>Pay</button></form>
  <form method="post" action="${ref}/fail" style="display:inline"><button>Fail</button></form>`
      : `<p>This payment is no longer pending. <a href="${escapeHtml(view.returnUrl)}">Back to the site</a></p>`
  }
</body></html>`;
}
