import {
  Controller,
  Get,
  HttpStatus,
  Param,
  Post,
  Redirect,
  Res,
} from '@nestjs/common';
import { Public } from '../../auth/authorization.decorators.js';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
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
 * The simulated gateway's hosted checkout page: no real money. Registered only
 * when PAYMENT_MODE=simulated (see AppModule); otherwise these routes don't
 * exist. Public, like a gateway's page: the reference is a random UUID and the
 * points always go to the payment's owner. "Pay" and "Fail" send a webhook
 * signed exactly like a gateway would, through the real webhook code, and are
 * accepted only while the payment is PENDING and not expired (409 otherwise).
 */
@Public()
@Controller('payments/simulated-checkout')
export class FakeCheckoutController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Get(':reference')
  async page(
    @Param('reference') reference: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    const html = renderPage(await this.view(reference));
    // Set only once the page exists, so a 404 stays a JSON error body.
    res.type('html');
    return html;
  }

  @Post(':reference/pay')
  @Redirect()
  async pay(@Param('reference') reference: string) {
    return this.confirm(reference, 'paid');
  }

  @Post(':reference/fail')
  @Redirect()
  async fail(@Param('reference') reference: string) {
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
        status === 'failed' ? 'Card declined (simulated payment)' : null,
    };
    const raw = Buffer.from(JSON.stringify(body));
    const secret =
      this.config.get('PAYMENT_WEBHOOK_SECRET', { infer: true }) ?? '';
    await this.payments.handleWebhook(
      raw,
      { [FAKE_SIGNATURE_HEADER]: FakePaymentGateway.sign(secret, raw) },
      { onlyPayable: true },
    );
    return { url: view.returnUrl, statusCode: HttpStatus.SEE_OTHER };
  }

  /** 404 for an unknown or malformed reference (a lookup, like every {id}). */
  private async view(reference: string): Promise<CheckoutView> {
    const view = referenceSchema.safeParse(reference).success
      ? await this.payments.checkoutView(reference)
      : null;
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
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Simulated checkout · دفع تجريبي</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 460px; margin: 48px auto; padding: 0 16px; }
  .warning { background: #fff3cd; border: 2px solid #e0a800; padding: 12px 16px; border-radius: 8px; font-weight: 600; }
  .warning p { margin: 4px 0; }
  button { font-size: 16px; padding: 10px 18px; margin-inline-end: 8px; cursor: pointer; }
</style></head>
<body>
  <div class="warning" role="alert">
    <p>دفع تجريبي: لن يُخصم أي مبلغ حقيقي.</p>
    <p dir="ltr" lang="en">Simulated payment: no real money is charged.</p>
  </div>
  <h1>${view.points} نقطة · <span dir="ltr" lang="en">${view.points} points</span></h1>
  <p>المبلغ · Amount: <strong dir="ltr">${amount}</strong><br>الحالة · Status: ${escapeHtml(view.status)}<br>المرجع · Reference: <code dir="ltr">${ref}</code></p>
  ${
    view.payable
      ? `<form method="post" action="${ref}/pay" style="display:inline"><button>ادفع · Pay</button></form>
  <form method="post" action="${ref}/fail" style="display:inline"><button>فشل الدفع · Fail</button></form>`
      : `<p>هذه العملية لم تعد معلّقة · This payment is no longer pending. <a href="${escapeHtml(view.returnUrl)}">العودة إلى الموقع · Back to the site</a></p>`
  }
</body></html>`;
}
