import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { configureApp } from '../src/app.setup.js';
import { AppException } from '../src/common/app.exception.js';
import { envSchema } from '../src/config/env.validation.js';
import { MailTransport } from '../src/mail/mail.transport.js';
import { FakeCheckoutModule } from '../src/payments/fake-checkout/fake-checkout.module.js';
import {
  FAKE_SIGNATURE_HEADER,
  FakePaymentGateway,
} from '../src/payments/gateway/fake-payment-gateway.js';
import { Payment, type PaymentStatus } from '../src/payments/payment.entity.js';
import { PointPackage } from '../src/payments/point-package.entity.js';
import { PaymentsModule } from '../src/payments/payments.module.js';
import { PaymentsService } from '../src/payments/payments.service.js';
import type { User } from '../src/users/user.entity.js';
import { WalletTransaction } from '../src/wallet/wallet-transaction.entity.js';
import {
  insertUser,
  reloadUser,
  resetDatabase,
  testDatabaseModule,
} from './helpers/test-db.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';
import { notificationRecipients } from './helpers/notifications.js';
import {
  SCALE_PACKAGE,
  SEEDED_PACKAGES,
  STARTER_PACKAGE,
  restoreSeededPackages,
} from './helpers/point-packages.js';

const SECRET = 'test-webhook-secret-1234';
const FRONTEND = 'https://app.example.com';
const STARTER = STARTER_PACKAGE.id;
const SCALE = SCALE_PACKAGE.id;
const HOUR_MS = 60 * 60 * 1000;

describe('Buying points (real database, HTTP)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let payments: PaymentsService;
  const mail = new MemoryMailTransport();
  const saved: Record<string, string | undefined> = {};

  beforeAll(async () => {
    for (const [key, value] of Object.entries({
      PAYMENT_MODE: 'simulated',
      PAYMENT_WEBHOOK_SECRET: SECRET,
      APP_URL: FRONTEND,
      JWT_SECRET:
        process.env.JWT_SECRET ?? 'test-only-secret-that-is-at-least-32-bytes',
    })) {
      saved[key] = process.env[key];
      process.env[key] = value;
    }
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          validationSchema: envSchema,
          ignoreEnvFile: true,
        }),
        testDatabaseModule(),
        PaymentsModule,
        FakeCheckoutModule,
      ],
    })
      .overrideProvider(MailTransport)
      .useValue(mail)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app);
    await app.init();
    dataSource = app.get(DataSource);
    payments = app.get(PaymentsService);
  });

  afterAll(async () => {
    await app.close();
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  beforeEach(async () => {
    await resetDatabase(dataSource);
    // The seeded packages are kept between tests: put back what a test may have changed.
    await restoreSeededPackages(dataSource);
    mail.clear();
  });

  const http = () => request(app.getHttpServer());

  /** Sends a webhook signed like the gateway would. */
  function webhook(body: object, secret = SECRET) {
    const raw = JSON.stringify(body);
    return http()
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set(FAKE_SIGNATURE_HEADER, FakePaymentGateway.sign(secret, raw))
      .send(raw);
  }

  async function buy(
    user: User,
    packageId: string = STARTER,
    returnTo?: string,
  ) {
    const { payment, checkoutUrl } = await payments.create(user.id, {
      packageId,
      acceptTerms: true,
      returnTo,
    });
    const row = await dataSource
      .getRepository(Payment)
      .findOneByOrFail({ id: payment.id });
    return { payment, checkoutUrl, reference: row.gatewayReference! };
  }

  const paid = (reference: string, amountCents = 1500, currency = 'USD') =>
    webhook({ reference, status: 'paid', amountCents, currency });

  const purchases = (userId: string) =>
    dataSource
      .getRepository(WalletTransaction)
      .findBy({ userId, type: 'PURCHASE' });

  const paymentRow = (id: string) =>
    dataSource.getRepository(Payment).findOneByOrFail({ id });

  /** Inserts a payment directly, e.g. to fill the purchase limit. */
  async function insertPayment(
    user: User,
    status: PaymentStatus,
    createdAgoMs = 0,
  ) {
    const createdAt = new Date(Date.now() - createdAgoMs);
    const repo = dataSource.getRepository(Payment);
    return repo.save(
      repo.create({
        userId: user.id,
        packageId: STARTER,
        points: 150,
        priceCents: 1500,
        currency: 'USD',
        status,
        gateway: 'fake',
        termsAcceptedAt: createdAt,
        expiresAt: new Date(createdAt.getTime() + HOUR_MS),
        createdAt,
      }),
    );
  }

  async function appError(fn: () => Promise<unknown>) {
    const error = await fn().then(
      () => {
        throw new Error('expected an AppException');
      },
      (e: unknown) => e,
    );
    if (!(error instanceof AppException)) throw error;
    return { status: error.getStatus(), body: error.getResponse() };
  }

  describe('GET /point-packages (PAY-01)', () => {
    it('lists the active packages in display order, without login', async () => {
      const res = await http().get('/api/v1/point-packages').expect(200);

      // The final catalog: Starter 150 = $15, Growth 300 = $25, Scale 600 = $45.
      expect(res.body.data).toEqual(
        SEEDED_PACKAGES.map((p) => ({ ...p, currency: 'USD' })),
      );
      expect(
        res.body.data.map(
          (p: { code: string; points: number; priceCents: number }) => [
            p.code,
            p.points,
            p.priceCents,
          ],
        ),
      ).toEqual([
        ['STARTER', 150, 1500],
        ['GROWTH', 300, 2500],
        ['SCALE', 600, 4500],
      ]);
    });

    it('hides an inactive package', async () => {
      await dataSource
        .getRepository(PointPackage)
        .update({ id: SCALE }, { isActive: false });
      const res = await http().get('/api/v1/point-packages').expect(200);
      expect(res.body.data.map((p: { code: string }) => p.code)).toEqual([
        'STARTER',
        'GROWTH',
      ]);
    });
  });

  describe('create a payment (PAY-02, PAY-04, PAY-05, PAY-R1)', () => {
    it('creates a PENDING payment with a snapshot of the package and returns the checkout URL', async () => {
      const user = await insertUser(dataSource);

      const { payment, checkoutUrl, reference } = await buy(
        user,
        STARTER,
        '/services/abc',
      );

      expect(payment).toMatchObject({
        status: 'PENDING',
        points: 150,
        priceCents: 1500,
        currency: 'USD',
        returnTo: '/services/abc',
        package: { code: 'STARTER' },
        paidAt: null,
      });
      expect(checkoutUrl).toBe(
        `http://localhost:3000/api/v1/payments/simulated-checkout/${reference}`,
      );
      const row = await paymentRow(payment.id);
      expect(row.gateway).toBe('fake');
      expect(row.termsAcceptedAt).toBeInstanceOf(Date);
      expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeCloseTo(
        HOUR_MS,
        -3,
      );
      // nothing added before the gateway confirms (PAY-07)
      expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(0);
    });

    it('keeps the snapshot when the package changes later', async () => {
      const user = await insertUser(dataSource);
      const { payment } = await buy(user);
      await dataSource
        .getRepository(PointPackage)
        .update({ id: STARTER }, { points: 999, priceCents: 1 });

      expect(await payments.getMine(user.id, payment.id)).toMatchObject({
        points: 150,
        priceCents: 1500,
      });
    });

    it('needs a verified member, an active package and accepted terms', async () => {
      const unverified = await insertUser(dataSource, {
        emailVerifiedAt: null,
      });
      const member = await insertUser(dataSource);
      await dataSource
        .getRepository(PointPackage)
        .update({ id: SCALE }, { isActive: false });

      expect(
        await appError(() =>
          payments.create(unverified.id, {
            packageId: STARTER,
            acceptTerms: true,
          }),
        ),
      ).toMatchObject({
        status: 403,
        body: { code: 'EMAIL_NOT_VERIFIED' },
      });
      expect(
        await appError(() =>
          payments.create(member.id, { packageId: SCALE, acceptTerms: true }),
        ),
      ).toMatchObject({
        status: 422,
        body: { code: 'PACKAGE_NOT_AVAILABLE' },
      });
      expect(
        await appError(() =>
          payments.create(member.id, {
            packageId: STARTER,
            acceptTerms: false as true,
          }),
        ),
      ).toMatchObject({ status: 400, body: { code: 'VALIDATION_ERROR' } });
      expect(await dataSource.getRepository(Payment).count()).toBe(0);
    });
  });

  describe('purchase limit: 5 PAID + PENDING in any 24 hours (PAY-12, v1.3.1)', () => {
    it('refuses the 6th with 422 LIMIT_REACHED', async () => {
      const user = await insertUser(dataSource);
      for (let i = 0; i < 3; i++)
        await insertPayment(user, 'PAID', 2 * HOUR_MS);
      await buy(user);
      await buy(user);

      expect(await appError(() => buy(user))).toMatchObject({
        status: 422,
        body: { code: 'LIMIT_REACHED' },
      });
    });

    it('does not count FAILED, EXPIRED, or payments older than 24 hours', async () => {
      const user = await insertUser(dataSource);
      await insertPayment(user, 'FAILED');
      await insertPayment(user, 'EXPIRED');
      await insertPayment(user, 'PAID', 25 * HOUR_MS);
      await insertPayment(user, 'PAID', 25 * HOUR_MS);
      for (let i = 0; i < 4; i++) await insertPayment(user, 'PAID');

      await expect(buy(user)).resolves.toBeDefined(); // the 5th that counts
      expect(await appError(() => buy(user))).toMatchObject({ status: 422 });
    });

    it('never rejects a verified paid webhook, even over the limit', async () => {
      const user = await insertUser(dataSource);
      const { payment, reference } = await buy(user);
      for (let i = 0; i < 5; i++) await insertPayment(user, 'PAID');

      await paid(reference).expect(200);

      expect((await paymentRow(payment.id)).status).toBe('PAID');
      expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(150);
    });
  });

  describe('POST /payments/webhook (PAY-06, PAY-R3 → PAY-R5, flow 22)', () => {
    it('400 INVALID_SIGNATURE for a wrong or missing signature, and nothing changes', async () => {
      const user = await insertUser(dataSource);
      const { payment, reference } = await buy(user);

      const wrong = await webhook(
        { reference, status: 'paid', amountCents: 1500, currency: 'USD' },
        'another-secret-12345',
      ).expect(400);
      expect(wrong.body).toEqual({
        error: {
          code: 'INVALID_SIGNATURE',
          message: 'Invalid payment gateway signature',
        },
      });
      await http()
        .post('/api/v1/payments/webhook')
        .send({ reference, status: 'paid', amountCents: 1500, currency: 'USD' })
        .expect(400);

      expect((await paymentRow(payment.id)).status).toBe('PENDING');
      expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(0);
    });

    it('paid: PAID and +points (PURCHASE with paymentId) in one go, receipt email', async () => {
      const user = await insertUser(dataSource, { pointsAvailable: 90 });
      const { payment, reference } = await buy(user);

      await paid(reference).expect(200);

      const row = await paymentRow(payment.id);
      expect(row.status).toBe('PAID');
      expect(row.paidAt).toBeInstanceOf(Date);
      expect(row.gatewayPayload).toMatchObject({ reference, status: 'paid' });
      expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(240);
      expect(await purchases(user.id)).toMatchObject([
        {
          paymentId: payment.id,
          availableChange: 150,
          availableAfter: 240,
          heldChange: 0,
        },
      ]);
      const [receipt] = mail.to(user.email);
      expect(receipt.subject).toBe('Payment receipt: 150 points added');
      for (const line of [
        'Package: Starter',
        'Points: 150',
        'Amount: 15.00 USD',
        `Payment reference: ${reference}`,
      ]) {
        expect(receipt.text).toContain(line);
      }
    });

    it('a repeated webhook answers 200 and changes nothing (PAY-R4)', async () => {
      const user = await insertUser(dataSource);
      const { reference } = await buy(user);
      await paid(reference).expect(200);

      await paid(reference).expect(200);
      await Promise.all([
        paid(reference).expect(200),
        paid(reference).expect(200),
      ]);

      expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(150);
      expect(await purchases(user.id)).toHaveLength(1);
      expect(mail.to(user.email)).toHaveLength(1); // one receipt
      expect(await notificationRecipients(dataSource, 'POINTS_PURCHASED', { points: 150 })).toEqual([user.email]);
    });

    it('two first webhooks at the same time still add the points once', async () => {
      const user = await insertUser(dataSource);
      const { reference } = await buy(user);

      await Promise.all(
        Array.from({ length: 4 }, () => paid(reference).expect(200)),
      );

      expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(150);
      expect(await purchases(user.id)).toHaveLength(1);
    });

    it.each(SEEDED_PACKAGES.map((p) => [p.code, p] as const))(
      'paid %s: adds exactly its points, with one PURCHASE entry',
      async (_code, pkg) => {
        const user = await insertUser(dataSource);
        const { payment, reference } = await buy(user, pkg.id);
        expect(payment).toMatchObject({
          points: pkg.points,
          priceCents: pkg.priceCents,
        });

        await paid(reference, pkg.priceCents).expect(200);

        expect((await paymentRow(payment.id)).status).toBe('PAID');
        expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(
          pkg.points,
        );
        expect(await purchases(user.id)).toMatchObject([
          { paymentId: payment.id, availableChange: pkg.points },
        ]);
      },
    );

    it('amount or currency mismatch: not marked paid, no points, 200 (PAY-R5)', async () => {
      const user = await insertUser(dataSource);
      const { payment, reference } = await buy(user);

      await paid(reference, 1000).expect(200);
      await paid(reference, 1500, 'EUR').expect(200);

      const row = await paymentRow(payment.id);
      expect(row.status).toBe('PENDING');
      expect(row.gatewayPayload).toMatchObject({ currency: 'EUR' }); // kept for the admin to check
      expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(0);
      expect(await purchases(user.id)).toHaveLength(0);
    });

    it('a late "paid" moves EXPIRED to PAID and adds the points (PAY-10)', async () => {
      const user = await insertUser(dataSource);
      const { payment, reference } = await buy(user);
      expect(
        await payments.expirePending(new Date(Date.now() + 2 * HOUR_MS)),
      ).toBe(1);
      expect((await paymentRow(payment.id)).status).toBe('EXPIRED');

      await paid(reference).expect(200);

      expect((await paymentRow(payment.id)).status).toBe('PAID');
      expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(150);
    });

    it('failed: FAILED with the reason and an email; a late "paid" still wins', async () => {
      const user = await insertUser(dataSource);
      const { payment, reference } = await buy(user);

      await webhook({
        reference,
        status: 'failed',
        amountCents: 1500,
        currency: 'USD',
        failureReason: 'Card declined',
      }).expect(200);

      let row = await paymentRow(payment.id);
      expect(row.status).toBe('FAILED');
      expect(row.failureReason).toBe('Card declined');
      expect(row.failedAt).toBeInstanceOf(Date);
      const [failedMail] = mail.to(user.email);
      expect(failedMail.subject).toBe('Your payment did not go through');
      expect(failedMail.text).toContain('Reason: Card declined');
      await vi.waitFor(async () => expect(await notificationRecipients(dataSource, 'PAYMENT_FAILED', { paymentId: payment.id })).toEqual([user.email]));

      await paid(reference).expect(200);
      row = await paymentRow(payment.id);
      expect(row.status).toBe('PAID');
      expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(150);
    });

    it('a late "failed" never undoes PAID', async () => {
      const user = await insertUser(dataSource);
      const { payment, reference } = await buy(user);
      await paid(reference).expect(200);

      await webhook({
        reference,
        status: 'failed',
        amountCents: 1500,
        currency: 'USD',
      }).expect(200);

      expect((await paymentRow(payment.id)).status).toBe('PAID');
      expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(150);
    });

    it('an unknown reference answers 200 and changes nothing', async () => {
      await paid('fake_00000000-0000-4000-8000-000000000000').expect(200);
      expect(await dataSource.getRepository(WalletTransaction).count()).toBe(0);
    });

    it('a signed but malformed body is 400 VALIDATION_ERROR', async () => {
      const res = await webhook({ hello: 'world' }).expect(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('expiry job (PAY-10, 12.7.7)', () => {
    it('expires only PENDING payments past expiresAt', async () => {
      const user = await insertUser(dataSource);
      const old = await insertPayment(user, 'PENDING', 2 * HOUR_MS);
      const fresh = await insertPayment(user, 'PENDING');
      const done = await insertPayment(user, 'PAID', 2 * HOUR_MS);

      expect(await payments.expirePending()).toBe(1);

      expect((await paymentRow(old.id)).status).toBe('EXPIRED');
      expect((await paymentRow(fresh.id)).status).toBe('PENDING');
      expect((await paymentRow(done.id)).status).toBe('PAID');
    });
  });

  describe('member and admin reads (PAY-14, ADM-13)', () => {
    it("shows a member only their own payments and returns 404 for other members' payments", async () => {
      const owner = await insertUser(dataSource);
      const other = await insertUser(dataSource);
      const { payment } = await buy(owner);

      expect(
        (await payments.listMine(owner.id, { page: 1, pageSize: 20 })).meta
          .total,
      ).toBe(1);
      expect(
        (await payments.listMine(other.id, { page: 1, pageSize: 20 })).meta
          .total,
      ).toBe(0);
      expect(
        await appError(() => payments.getMine(other.id, payment.id)),
      ).toMatchObject({ status: 404 });
    });

    it('lets the admin filter and see the gateway details; totals count PAID only', async () => {
      const a = await insertUser(dataSource);
      const b = await insertUser(dataSource);
      const first = await buy(a);
      await buy(b);
      await paid(first.reference).expect(200);

      const paidOnly = await payments.adminList({
        status: 'PAID',
        page: 1,
        pageSize: 20,
      });
      expect(paidOnly.meta.total).toBe(1);
      expect(paidOnly.data[0]).toMatchObject({
        user: { id: a.id, email: a.email },
        gateway: 'fake',
        gatewayReference: first.reference,
        gatewayPayload: expect.objectContaining({ status: 'paid' }),
      });
      expect(
        (await payments.adminList({ userId: b.id, page: 1, pageSize: 20 })).meta
          .total,
      ).toBe(1);
      expect(
        (
          await payments.adminList({
            from: new Date(Date.now() + HOUR_MS),
            page: 1,
            pageSize: 20,
          })
        ).meta.total,
      ).toBe(0);
      expect(await payments.salesTotals()).toEqual({
        pointsSold: { thisMonth: 150, total: 150 },
        revenueCents: { thisMonth: 1500, total: 1500 },
      });
    });
  });

  describe('simulated checkout (PAYMENT_MODE=simulated)', () => {
    const checkout = (reference: string, action = '') =>
      `/api/v1/payments/simulated-checkout/${reference}${action}`;
    const WARNING_AR = 'دفع تجريبي: لن يُخصم أي مبلغ حقيقي.';
    const WARNING_EN = 'Simulated payment: no real money is charged.';

    it('GET: the page with the warning in Arabic and English, and Pay / Fail', async () => {
      const user = await insertUser(dataSource);
      const { reference } = await buy(user);

      const page = await http().get(checkout(reference)).expect(200);
      expect(page.headers['content-type']).toMatch(/^text\/html/);
      expect(page.text).toContain(WARNING_AR);
      expect(page.text).toContain(WARNING_EN);
      expect(page.text).toContain('150 points');
      expect(page.text).toContain('15.00 USD');
      expect(page.text).toContain(`action="${reference}/pay"`);
      expect(page.text).toContain(`action="${reference}/fail"`);
    });

    it('Pay: 303 back to the site, PAID, points once, a receipt that says simulated; 409 the second time', async () => {
      const user = await insertUser(dataSource);
      const { payment, reference } = await buy(user, STARTER, '/services/abc');

      const res = await http().post(checkout(reference, '/pay')).expect(303);
      expect(res.headers.location).toBe(
        `${FRONTEND}/services/abc?paymentId=${payment.id}`,
      );
      expect((await paymentRow(payment.id)).status).toBe('PAID');
      expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(150);
      const [receipt] = mail.to(user.email);
      expect(receipt.text).toContain(
        'This was a simulated payment: no real money was charged.',
      );

      const again = await http().post(checkout(reference, '/pay')).expect(409);
      expect(again.body.error.code).toBe('INVALID_STATE_TRANSITION');
      expect(await purchases(user.id)).toHaveLength(1);
      expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(150);
      // The page no longer offers the buttons.
      const page = await http().get(checkout(reference)).expect(200);
      expect(page.text).not.toContain('/pay"');
    });

    it('Pay pressed twice at once: one 303, one 409, the points once', async () => {
      const user = await insertUser(dataSource);
      const { reference } = await buy(user);

      const statuses = (
        await Promise.all([
          http().post(checkout(reference, '/pay')),
          http().post(checkout(reference, '/pay')),
        ])
      )
        .map((r) => r.status)
        .sort((a, b) => a - b);
      expect(statuses).toEqual([303, 409]);
      expect(await purchases(user.id)).toHaveLength(1);
      expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(150);
    });

    it('Fail: 303 to the wallet, FAILED, an email that says simulated; 409 the second time', async () => {
      const user = await insertUser(dataSource);
      const { payment, reference } = await buy(user);

      const res = await http().post(checkout(reference, '/fail')).expect(303);
      expect(res.headers.location).toBe(
        `${FRONTEND}/wallet?paymentId=${payment.id}`,
      );
      expect((await paymentRow(payment.id)).status).toBe('FAILED');
      expect(mail.to(user.email)[0].text).toContain(
        'This was a simulated payment: no real money was charged.',
      );

      const again = await http().post(checkout(reference, '/fail')).expect(409);
      expect(again.body.error.code).toBe('INVALID_STATE_TRANSITION');
    });

    it('never pays an EXPIRED, FAILED or past-expiry payment: 409 and no points (the daily-limit hole)', async () => {
      const user = await insertUser(dataSource);
      const states: Array<{ status?: PaymentStatus; expiresAt?: Date }> = [
        { status: 'EXPIRED' },
        { status: 'FAILED' },
        // Still PENDING because the expiry job hasn't run yet.
        { expiresAt: new Date(Date.now() - 1000) },
      ];
      for (const state of states) {
        const { payment, reference } = await buy(user);
        await dataSource
          .getRepository(Payment)
          .update({ id: payment.id }, state);

        for (const action of ['/pay', '/fail']) {
          const res = await http()
            .post(checkout(reference, action))
            .expect(409);
          expect(res.body.error.code).toBe('INVALID_STATE_TRANSITION');
        }
        const page = await http().get(checkout(reference)).expect(200);
        expect(page.text).not.toContain('/pay"');
        expect(page.text).toContain('This payment is no longer pending');
        expect((await paymentRow(payment.id)).status).toBe(
          state.status ?? 'PENDING',
        );
      }
      expect(await purchases(user.id)).toHaveLength(0);
      expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(0);
    });

    it('404 for an unknown or malformed reference', async () => {
      for (const reference of [
        'fake_00000000-0000-4000-8000-000000000000',
        'nope',
      ]) {
        for (const req of [
          http().get(checkout(reference)),
          http().post(checkout(reference, '/pay')),
          http().post(checkout(reference, '/fail')),
        ]) {
          const res = await req.expect(404);
          expect(res.body.error.code).toBe('NOT_FOUND');
        }
      }
    });
  });
});
