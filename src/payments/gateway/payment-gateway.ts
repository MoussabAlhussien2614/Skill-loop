import type { IncomingHttpHeaders } from 'node:http';

export interface CheckoutRequest {
  /** Our payment id; gateways that accept metadata should echo it in the webhook. */
  paymentId: string;
  /** Always from the database, never from the request (PAY-R1). */
  amountCents: number;
  currency: string;
  /** Shown on the gateway page, e.g. "Starter: 220 points". */
  description: string;
  /** Where the gateway sends the member back (our website, PAY-08). */
  returnUrl: string;
}

export interface CheckoutSession {
  /** The gateway's hosted checkout page (the card form is there, PAY-R2). */
  checkoutUrl: string;
  /** The gateway's id for this payment: finds the payment when the webhook arrives. */
  reference: string;
}

/** What a webhook says, in our words. */
export interface WebhookEvent {
  /** PAID / FAILED change the payment; IGNORED is anything else the gateway reports. */
  outcome: 'PAID' | 'FAILED' | 'IGNORED';
  reference: string | null;
  /** Our payment id, when the gateway echoes it back. */
  paymentId: string | null;
  amountCents: number | null;
  currency: string | null;
  failureReason: string | null;
  /** What we store as `gatewayPayload`: never card data. */
  payload: Record<string, unknown>;
}

/** The webhook body is signed correctly but not in the expected format. */
export class WebhookParseError extends Error {}

/**
 * A payment gateway with a hosted checkout page and a signed server-to-server
 * confirmation (SRS 12.7). The company is not chosen yet: adding it means one
 * new implementation of this class, selected in PaymentsModule.
 */
export abstract class PaymentGateway {
  /** Stored in `payments.gateway`. */
  abstract readonly name: string;

  /** Calls the gateway (HTTP): never inside a database transaction. */
  abstract createCheckout(request: CheckoutRequest): Promise<CheckoutSession>;

  /** True only if the webhook really comes from the gateway (PAY-R3). */
  abstract verifyWebhook(
    rawBody: Buffer,
    headers: IncomingHttpHeaders,
  ): boolean;

  /** Reads a verified webhook. Throws WebhookParseError if the body is malformed. */
  abstract parseWebhook(rawBody: Buffer): WebhookEvent;
}
