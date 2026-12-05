import type { IncomingHttpHeaders } from 'node:http';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  DataSource,
  LessThanOrEqual,
  MoreThan,
  MoreThanOrEqual,
  Repository,
  type FindOptionsWhere,
  type QueryDeepPartialEntity,
} from 'typeorm';
import { z } from 'zod';
import { AppException } from '../common/app.exception.js';
import { pageOf, skipTake, type Page } from '../common/pagination.js';
import { RateLimiter } from '../common/rate-limiter.js';
import type { Env } from '../config/env.validation.js';
import { MailService } from '../mail/mail.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { User } from '../users/user.entity.js';
import { assertVerifiedMember } from '../users/verified-member.js';
import { WalletService } from '../wallet/wallet.service.js';
import { FakePaymentGateway } from './gateway/fake-payment-gateway.js';
import {
  PaymentGateway,
  WebhookParseError,
  type WebhookEvent,
} from './gateway/payment-gateway.js';
import { Payment } from './payment.entity.js';
import { PointPackage } from './point-package.entity.js';
import {
  toAdminPaymentResponse,
  toPaymentResponse,
  type AdminPaymentResponse,
  type CreatePaymentResponse,
  type PaymentResponse,
} from './payments.responses.js';
import type {
  AdminPaymentsQuery,
  CreatePaymentInput,
  MyPaymentsQuery,
} from './payments.schemas.js';
import { PointPackagesService } from './point-packages.service.js';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** NFR-03: POST /payments per member, on top of PAY-12 (5 paid or pending a day). */
const CREATE_LIMIT = { bucket: 'payment-create', max: 10, windowMs: HOUR_MS };

export interface SalesTotals {
  pointsSold: { thisMonth: number; total: number };
  revenueCents: { thisMonth: number; total: number };
}

/** What the fake gateway's dev page needs about a payment. */
export interface CheckoutView {
  paymentId: string;
  reference: string;
  status: Payment['status'];
  /** PENDING and not past expiresAt: the only state the simulated Pay / Fail accept. */
  payable: boolean;
  points: number;
  priceCents: number;
  currency: string;
  returnUrl: string;
}

/**
 * Buying points (SRS 12.7, PAY-01 → PAY-15, PAY-R1 → PAY-R5). Points are added
 * only from a verified gateway webhook, in one database transaction with the
 * payment becoming PAID, and at most once per payment.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectRepository(Payment)
    private readonly payments: Repository<Payment>,
    private readonly dataSource: DataSource,
    private readonly packages: PointPackagesService,
    private readonly gateway: PaymentGateway,
    private readonly wallet: WalletService,
    private readonly settings: SettingsService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService<Env, true>,
    private readonly limiter: RateLimiter,
  ) {}

  // ---------------------------------------------------------------- member

  /**
   * POST /payments (PAY-02, PAY-04, PAY-05, PAY-12, PAY-R1): a PENDING payment
   * with a snapshot of the package, then the gateway's checkout URL.
   */
  async create(
    userId: string,
    input: CreatePaymentInput,
  ): Promise<CreatePaymentResponse> {
    // First, so a limited request costs nothing more (429 RATE_LIMITED).
    this.limiter.hit(
      CREATE_LIMIT.bucket,
      userId,
      CREATE_LIMIT.max,
      CREATE_LIMIT.windowMs,
    );
    if (input.acceptTerms !== true) {
      // The schema already requires it; checked again because it is the legal proof (PAY-04).
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        'Some fields are invalid',
        [{ field: 'acceptTerms', message: 'You must accept the terms' }],
      );
    }
    const pkg = await this.packages.findAvailable(input.packageId);
    const maxPerDay = await this.settings.getNumber('payments.max_per_day');
    const expiryMinutes = await this.settings.getNumber(
      'payments.pending_expiry_minutes',
    );

    const payment = await this.dataSource.transaction(async (manager) => {
      // Locking the member's row makes the limit count exact under parallel requests.
      const user = await manager.getRepository(User).findOne({
        where: { id: userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!user)
        throw new AppException(
          HttpStatus.NOT_FOUND,
          'NOT_FOUND',
          'Member not found',
        );
      assertVerifiedMember(user);

      const now = new Date();
      // PAY-12 (v1.3.1): PAID + still-PENDING payments in the last 24 hours.
      const recent = await manager
        .getRepository(Payment)
        .createQueryBuilder('p')
        .where('p.user_id = :userId', { userId })
        .andWhere('p.created_at > :since', {
          since: new Date(now.getTime() - DAY_MS),
        })
        .andWhere(
          `(p.status = 'PAID' OR (p.status = 'PENDING' AND p.expires_at > :now))`,
          { now },
        )
        .getCount();
      if (recent >= maxPerDay) {
        throw new AppException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'LIMIT_REACHED',
          `You can buy at most ${maxPerDay} packages in 24 hours`,
        );
      }

      const repo = manager.getRepository(Payment);
      return repo.save(
        repo.create({
          userId,
          packageId: pkg.id,
          points: pkg.points,
          priceCents: pkg.priceCents,
          currency: pkg.currency,
          status: 'PENDING',
          gateway: this.gateway.name,
          returnTo: input.returnTo ?? null,
          termsAcceptedAt: now,
          expiresAt: new Date(now.getTime() + expiryMinutes * MINUTE_MS),
        }),
      );
    });

    // The gateway call happens outside the transaction (never hold a DB connection on HTTP).
    let session;
    try {
      session = await this.gateway.createCheckout({
        paymentId: payment.id,
        amountCents: payment.priceCents,
        currency: payment.currency,
        description: `${pkg.nameEn}: ${pkg.points} points`,
        returnUrl: this.returnUrl(payment),
      });
    } catch (error) {
      await this.payments.update(
        { id: payment.id, status: 'PENDING' },
        {
          status: 'FAILED',
          failedAt: new Date(),
          failureReason: 'Could not start the payment',
        },
      );
      throw error;
    }
    await this.payments.update(
      { id: payment.id },
      { gatewayReference: session.reference },
    );

    payment.gatewayReference = session.reference;
    payment.package = pkg;
    return {
      payment: toPaymentResponse(payment),
      checkoutUrl: session.checkoutUrl,
    };
  }

  /** GET /payments (PAY-14): my payments, newest first. */
  async listMine(
    userId: string,
    query: MyPaymentsQuery,
  ): Promise<Page<PaymentResponse>> {
    const where: FindOptionsWhere<Payment> = {
      userId,
      ...(query.status && { status: query.status }),
    };
    const [rows, total] = await this.payments.findAndCount({
      where,
      relations: { package: true },
      order: { createdAt: 'DESC' },
      ...skipTake(query),
    });
    return pageOf(rows.map(toPaymentResponse), total, query);
  }

  /** GET /payments/{id} (PAY-08): the owner only; someone else's payment is 403 (contract). */
  async getMine(userId: string, id: string): Promise<PaymentResponse> {
    if (!isUuid(id)) throw notFound();
    const payment = await this.payments.findOne({
      where: { id },
      relations: { package: true },
    });
    if (!payment) throw notFound();
    if (payment.userId !== userId) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'FORBIDDEN',
        'You are not allowed to do this',
      );
    }
    return toPaymentResponse(payment);
  }

  // --------------------------------------------------------------- webhook

  /**
   * POST /payments/webhook (PAY-06, PAY-10, PAY-R3 → PAY-R5, flow 22).
   * Throws only for a bad signature (400 INVALID_SIGNATURE) or a malformed
   * body (400 VALIDATION_ERROR); everything else answers 200 so the gateway
   * stops retrying, including repeats.
   *
   * `onlyPayable` is for the simulated checkout's Pay / Fail only: there the
   * payment must still be PENDING and not past expiresAt, checked under the
   * row lock, else 409 INVALID_STATE_TRANSITION (404 when unknown). Without
   * it a member could let payments expire, which frees the daily limit, and
   * pay them later for free points. A real gateway's late "paid" still counts
   * (PAY-10): there the money was really taken.
   */
  async handleWebhook(
    rawBody: Buffer | undefined,
    headers: IncomingHttpHeaders,
    { onlyPayable = false }: { onlyPayable?: boolean } = {},
  ): Promise<void> {
    if (!rawBody || !this.gateway.verifyWebhook(rawBody, headers)) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'INVALID_SIGNATURE',
        'Invalid payment gateway signature',
      );
    }
    let event: WebhookEvent;
    try {
      event = this.gateway.parseWebhook(rawBody);
    } catch (error) {
      if (!(error instanceof WebhookParseError)) throw error;
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        'Invalid webhook body',
      );
    }
    if (event.outcome === 'IGNORED') return;

    const payment = await this.findForEvent(event);
    if (!payment && onlyPayable) throw notFound();
    if (!payment) {
      this.logger.warn(
        `Webhook for an unknown payment (reference ${event.reference}, id ${event.paymentId})`,
      );
      return;
    }

    if (event.outcome === 'FAILED')
      return this.markFailed(payment, event, onlyPayable);
    return this.markPaid(payment, event, onlyPayable);
  }

  // ------------------------------------------------------------------- job

  /** PENDING past expiresAt → EXPIRED (PAY-10, 12.7.7). One statement: safe on several instances. */
  async expirePending(now: Date = new Date()): Promise<number> {
    const result = await this.payments
      .createQueryBuilder()
      .update(Payment)
      .set({ status: 'EXPIRED' })
      .where(`"status" = 'PENDING' AND "expires_at" <= :now`, { now })
      .execute();
    return result.affected ?? 0;
  }

  // ----------------------------------------------------------------- admin

  /** GET /admin/payments: filter by status, member, date range; newest first (ADM-13). */
  async adminList(
    query: AdminPaymentsQuery,
  ): Promise<Page<AdminPaymentResponse>> {
    const where: FindOptionsWhere<Payment> = {
      ...(query.status && { status: query.status }),
      ...(query.userId && { userId: query.userId }),
      ...createdBetween(query.from, query.to),
    };
    const [rows, total] = await this.payments.findAndCount({
      where,
      relations: { package: true, user: true },
      order: { createdAt: 'DESC' },
      ...skipTake(query),
    });
    return pageOf(rows.map(toAdminPaymentResponse), total, query);
  }

  /** GET /admin/payments/{id}. */
  async adminGet(id: string): Promise<AdminPaymentResponse> {
    if (!isUuid(id)) throw notFound();
    const payment = await this.payments.findOne({
      where: { id },
      relations: { package: true, user: true },
    });
    if (!payment) throw notFound();
    return toAdminPaymentResponse(payment);
  }

  /** Points sold and revenue from PAID payments, for the admin dashboard. Month in UTC. */
  async salesTotals(now: Date = new Date()): Promise<SalesTotals> {
    const monthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    );
    const [row] = (await this.dataSource.query(
      `SELECT COALESCE(SUM("points"), 0)::int AS "pointsTotal",
              COALESCE(SUM("points") FILTER (WHERE "paid_at" >= $1), 0)::int AS "pointsMonth",
              COALESCE(SUM("price_cents"), 0)::int AS "revenueTotal",
              COALESCE(SUM("price_cents") FILTER (WHERE "paid_at" >= $1), 0)::int AS "revenueMonth"
         FROM "payments" WHERE "status" = 'PAID'`,
      [monthStart],
    )) as Array<
      Record<
        'pointsTotal' | 'pointsMonth' | 'revenueTotal' | 'revenueMonth',
        number
      >
    >;
    return {
      pointsSold: { thisMonth: row.pointsMonth, total: row.pointsTotal },
      revenueCents: { thisMonth: row.revenueMonth, total: row.revenueTotal },
    };
  }

  // ---------------------------------------------- simulated gateway (fake)

  /** For the simulated checkout page only (PAYMENT_MODE=simulated). */
  async checkoutView(reference: string): Promise<CheckoutView | null> {
    const payment = await this.payments.findOneBy({
      gatewayReference: reference,
    });
    if (!payment) return null;
    return {
      paymentId: payment.id,
      reference,
      status: payment.status,
      payable: isPayable(payment, new Date()),
      points: payment.points,
      priceCents: payment.priceCents,
      currency: payment.currency,
      returnUrl: this.returnUrl(payment),
    };
  }

  // --------------------------------------------------------------- helpers

  private async findForEvent(event: WebhookEvent): Promise<Payment | null> {
    if (event.reference) {
      const byReference = await this.payments.findOneBy({
        gatewayReference: event.reference,
      });
      if (byReference) return byReference;
    }
    // The webhook can arrive before we saved the reference: fall back to our own id,
    // but only for a payment of this gateway that has no other reference.
    if (event.paymentId) {
      const byId = await this.payments.findOneBy({
        id: event.paymentId,
        gateway: this.gateway.name,
      });
      if (
        byId &&
        (byId.gatewayReference === null ||
          byId.gatewayReference === event.reference)
      )
        return byId;
    }
    return null;
  }

  private async markFailed(
    payment: Payment,
    event: WebhookEvent,
    onlyPayable: boolean,
  ): Promise<void> {
    // Only a PENDING payment fails: a late "failed" never undoes PAID (flow 22).
    // One conditional statement, so the check and the change share the row lock.
    const result = await this.payments.update(
      {
        id: payment.id,
        status: 'PENDING',
        ...(onlyPayable && { expiresAt: MoreThan(new Date()) }),
      },
      {
        status: 'FAILED',
        failedAt: new Date(),
        failureReason: event.failureReason ?? 'The payment was not completed',
        gatewayPayload: jsonb(event.payload),
        ...(payment.gatewayReference === null &&
          event.reference && { gatewayReference: event.reference }),
      },
    );
    if (!result.affected) {
      if (onlyPayable) throw notPayable();
      return;
    }
    void this.notifications.notify(null, {
      userId: payment.userId, type: 'PAYMENT_FAILED', data: { paymentId: payment.id },
    });
    const user = await this.dataSource
      .getRepository(User)
      .findOneBy({ id: payment.userId });
    if (user) {
      // Never awaited: MailService never throws (it logs).
      void this.mail.sendPaymentFailed(
        user,
        payment.id,
        event.failureReason ?? 'The payment was not completed',
        this.isSimulated(),
      );
    }
  }

  private async markPaid(
    payment: Payment,
    event: WebhookEvent,
    onlyPayable: boolean,
  ): Promise<void> {
    // PAY-R5: the confirmation must be for exactly what was sold.
    if (
      event.amountCents !== payment.priceCents ||
      event.currency?.toUpperCase() !== payment.currency.toUpperCase()
    ) {
      this.logger.error(
        `ALERT payment ${payment.id}: gateway says ${event.amountCents} ${event.currency}, expected ` +
          `${payment.priceCents} ${payment.currency}. Not marked paid; check it by hand.`,
      );
      await this.payments.update(
        { id: payment.id },
        { gatewayPayload: jsonb(event.payload) },
      );
      return;
    }

    const paid = await this.dataSource.transaction(async (manager) => {
      // The row lock makes repeated webhooks run one after the other.
      const locked = await manager.getRepository(Payment).findOne({
        where: { id: payment.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (onlyPayable && (!locked || !isPayable(locked, new Date())))
        throw notPayable();
      if (!locked || locked.status === 'PAID') return null; // a repeat: nothing to do (PAY-R4)

      // PENDING, FAILED or EXPIRED → PAID: a late "paid" still counts, the money was taken (PAY-10).
      const paidAt = new Date();
      await manager.update(
        Payment,
        { id: locked.id },
        {
          status: 'PAID',
          paidAt,
          gatewayPayload: jsonb(event.payload),
          ...(locked.gatewayReference === null &&
            event.reference && { gatewayReference: event.reference }),
        },
      );
      // Unique payment_id: even a bug here can't add the points twice (WAL-R5).
      await this.wallet.apply(manager, {
        userId: locked.userId,
        type: 'PURCHASE',
        availableChange: locked.points,
        paymentId: locked.id,
      });
      await this.notifications.notify(manager, {
        userId: locked.userId, type: 'POINTS_PURCHASED',
        data: { paymentId: locked.id, points: locked.points },
      });
      return {
        id: locked.id,
        userId: locked.userId,
        packageId: locked.packageId,
        points: locked.points,
        priceCents: locked.priceCents,
        currency: locked.currency,
        paidAt,
        gatewayReference: locked.gatewayReference ?? event.reference,
      };
    });

    if (!paid) return;
    // The receipt is sent after the commit (PAY-13).
    const [user, pkg] = await Promise.all([
      this.dataSource.getRepository(User).findOneBy({ id: paid.userId }),
      this.dataSource
        .getRepository(PointPackage)
        .findOneBy({ id: paid.packageId }),
    ]);
    if (!user) return;
    void this.mail.sendPaymentReceipt(user, paid.id, {
      packageName: (user.language === 'ar' ? pkg?.nameAr : pkg?.nameEn) ?? '-',
      points: paid.points,
      priceCents: paid.priceCents,
      currency: paid.currency,
      paidAt: paid.paidAt,
      reference: paid.gatewayReference,
      simulated: this.isSimulated(),
    });
  }

  /** The simulated gateway (PAYMENT_MODE=simulated): emails say no money was charged. */
  private isSimulated(): boolean {
    return this.gateway instanceof FakePaymentGateway;
  }

  /** Our website page the gateway sends the member back to (PAY-08): returnTo or the wallet. */
  private returnUrl(payment: Pick<Payment, 'id' | 'returnTo'>): string {
    const frontend = new URL(this.config.get('APP_URL', { infer: true }));
    const url = new URL(payment.returnTo ?? '/wallet', frontend);
    // returnTo is validated as a relative path; this is the second lock on the door.
    if (url.origin !== frontend.origin)
      throw new Error(`returnTo left the site: ${payment.returnTo}`);
    url.searchParams.set('paymentId', payment.id);
    return url.toString();
  }
}

/** The simulated Pay / Fail accept only this state. */
function isPayable(
  payment: Pick<Payment, 'status' | 'expiresAt'>,
  now: Date,
): boolean {
  return payment.status === 'PENDING' && payment.expiresAt > now;
}

function notPayable(): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    'INVALID_STATE_TRANSITION',
    'This payment is no longer pending',
  );
}

function notFound(): AppException {
  return new AppException(
    HttpStatus.NOT_FOUND,
    'NOT_FOUND',
    'Payment not found',
  );
}

/** TypeORM's update types can't express a jsonb object column; the value is stored as it is. */
function jsonb(
  value: Record<string, unknown>,
): QueryDeepPartialEntity<Payment>['gatewayPayload'] {
  return value as QueryDeepPartialEntity<Payment>['gatewayPayload'];
}

/** A malformed id is simply not found (no 500 from PostgreSQL's uuid parser). */
function isUuid(id: string): boolean {
  return z.uuid().safeParse(id).success;
}

function createdBetween(from?: Date, to?: Date): FindOptionsWhere<Payment> {
  if (from && to) return { createdAt: Between(from, to) };
  if (from) return { createdAt: MoreThanOrEqual(from) };
  if (to) return { createdAt: LessThanOrEqual(to) };
  return {};
}
