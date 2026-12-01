import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource, Not, In } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { AuthTokensService } from '../src/auth/auth-tokens.service.js';
import { MailTransport } from '../src/mail/mail.transport.js';
import {
  FAKE_SIGNATURE_HEADER,
  FakePaymentGateway,
} from '../src/payments/gateway/fake-payment-gateway.js';
import { PaymentGateway } from '../src/payments/gateway/payment-gateway.js';
import { Payment } from '../src/payments/payment.entity.js';
import { PointPackage } from '../src/payments/point-package.entity.js';
import type { User } from '../src/users/user.entity.js';
import { adminActions } from './helpers/admin.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';
import { insertUser, resetDatabase } from './helpers/test-db.js';

const SECRET = 'test-webhook-secret-1234';
const STARTER = '7a1e5c00-0000-4000-8000-000000000001';
const SEEDED_CODES = ['STARTER', 'GROWTH', 'SCALE'];
const MISSING = '00000000-0000-4000-8000-000000000000';

type Auth = { Authorization: string };

describe('Points routes: payments and packages (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let member: User;
  let memberAuth: Auth;
  let adminAuth: Auth;
  const http = () => request(app.getHttpServer());

  const signIn = async (user: User): Promise<Auth> => {
    const { accessToken } = await app
      .get(AuthTokensService)
      .issueAccess(user.id);
    return { Authorization: `Bearer ${accessToken}` };
  };

  const buy = (auth: Auth = memberAuth, body: object = {}) =>
    http()
      .post('/api/v1/payments')
      .set(auth)
      .send({ packageId: STARTER, acceptTerms: true, ...body });

  /** The fake gateway's signed "paid" webhook for a payment. */
  const paidWebhook = async (paymentId: string) => {
    const row = await dataSource
      .getRepository(Payment)
      .findOneByOrFail({ id: paymentId });
    const raw = JSON.stringify({
      reference: row.gatewayReference,
      paymentId: row.id,
      status: 'paid',
      amountCents: row.priceCents,
      currency: row.currency,
    });
    return http()
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set(FAKE_SIGNATURE_HEADER, FakePaymentGateway.sign(SECRET, raw))
      .send(raw);
  };

  beforeAll(async () => {
    // AppModule reads its env when imported, so the gateway is swapped here
    // instead of through PAYMENT_FAKE_GATEWAY.
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailTransport)
      .useValue(new MemoryMailTransport())
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .overrideProvider(PaymentGateway)
      .useValue(new FakePaymentGateway(SECRET, 'http://api.test'))
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    configureApp(app);
    await app.init();
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(dataSource);
    // Packages survive the reset: drop the ones a test created, restore the seeded ones.
    const packages = dataSource.getRepository(PointPackage);
    await packages.delete({ code: Not(In(SEEDED_CODES)) });
    await packages.update(
      { code: 'STARTER' },
      { points: 220, priceCents: 2000, isActive: true, sortOrder: 1 },
    );
    member = await insertUser(dataSource, { fullName: 'Samer' });
    memberAuth = await signIn(member);
    adminAuth = await signIn(
      await insertUser(dataSource, { fullName: 'Boss', role: 'ADMIN' }),
    );
  });

  // --- member ------------------------------------------------------------------

  describe('POST /payments', () => {
    it('201: a PENDING payment with the snapshot and the checkout URL', async () => {
      const res = await buy(memberAuth, { returnTo: '/wallet' }).expect(201);

      expect(Object.keys(res.body).sort()).toEqual(['checkoutUrl', 'payment']);
      expect(res.body.payment).toMatchObject({
        status: 'PENDING',
        points: 220,
        priceCents: 2000,
        currency: 'USD',
        returnTo: '/wallet',
        package: { id: STARTER, code: 'STARTER' },
      });
      expect(res.body.checkoutUrl).toMatch(/^http/);
    });

    it('403 EMAIL_NOT_VERIFIED, 422 PACKAGE_NOT_AVAILABLE, 400 without the terms, 401 without login', async () => {
      const unverified = await insertUser(dataSource, {
        emailVerifiedAt: null,
      });
      const notVerified = await buy(await signIn(unverified)).expect(403);
      expect(notVerified.body.error.code).toBe('EMAIL_NOT_VERIFIED');

      const missing = await buy(memberAuth, { packageId: MISSING }).expect(422);
      expect(missing.body.error.code).toBe('PACKAGE_NOT_AVAILABLE');

      const terms = await buy(memberAuth, { acceptTerms: false }).expect(400);
      expect(terms.body.error.details[0].field).toBe('acceptTerms');

      await http()
        .post('/api/v1/payments')
        .send({ packageId: STARTER, acceptTerms: true })
        .expect(401);
    });

    it('429 RATE_LIMITED on the 11th create in an hour (after PAY-12 already says LIMIT_REACHED)', async () => {
      const codes: number[] = [];
      for (let i = 0; i < 11; i += 1) codes.push((await buy()).status);

      expect(codes).toEqual([
        ...Array<number>(5).fill(201), // PAY-12: 5 paid or pending a day
        ...Array<number>(5).fill(422), // LIMIT_REACHED, still counted by the limiter
        429,
      ]);
      const limited = await buy().expect(429);
      expect(limited.body.error.code).toBe('RATE_LIMITED');
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);

      // Per member: someone else is not affected.
      const other = await insertUser(dataSource);
      await buy(await signIn(other)).expect(201);
    });
  });

  describe('GET /payments and GET /payments/{id}', () => {
    it('200: my payments, and one of them; PAID after the gateway confirms', async () => {
      const id = (await buy().expect(201)).body.payment.id as string;
      expect((await paidWebhook(id)).status).toBe(200);

      const list = await http()
        .get('/api/v1/payments?status=PAID')
        .set(memberAuth)
        .expect(200);
      expect(list.body.meta).toEqual({ page: 1, pageSize: 20, total: 1 });
      expect(list.body.data[0]).toMatchObject({ id, status: 'PAID' });

      const one = await http()
        .get(`/api/v1/payments/${id}`)
        .set(memberAuth)
        .expect(200);
      expect(one.body).toMatchObject({ id, status: 'PAID', points: 220 });
      expect(one.body.paidAt).not.toBeNull();
    });

    it("403 for someone else's payment, 404 for a missing or malformed id, 401 without login", async () => {
      const id = (await buy().expect(201)).body.payment.id as string;
      const other = await signIn(await insertUser(dataSource));

      const forbidden = await http()
        .get(`/api/v1/payments/${id}`)
        .set(other)
        .expect(403);
      expect(forbidden.body.error.code).toBe('FORBIDDEN');
      await http()
        .get(`/api/v1/payments/${MISSING}`)
        .set(memberAuth)
        .expect(404);
      await http()
        .get('/api/v1/payments/not-a-uuid')
        .set(memberAuth)
        .expect(404);
      await http().get('/api/v1/payments').expect(401);
    });
  });

  // --- admin -------------------------------------------------------------------

  describe('GET /admin/payments and GET /admin/payments/{id}', () => {
    it('200: filters by member, status and a date-only `to` that covers the whole day', async () => {
      const id = (await buy().expect(201)).body.payment.id as string;
      await buy(await signIn(await insertUser(dataSource))).expect(201);
      const today = new Date().toISOString().slice(0, 10);

      const res = await http()
        .get('/api/v1/admin/payments')
        .query({ userId: member.id, status: 'PENDING', to: today })
        .set(adminAuth)
        .expect(200);
      expect(res.body.meta.total).toBe(1);
      expect(res.body.data[0]).toMatchObject({
        id,
        user: { id: member.id },
      });

      const one = await http()
        .get(`/api/v1/admin/payments/${id}`)
        .set(adminAuth)
        .expect(200);
      expect(one.body).toMatchObject({ id, gateway: 'fake' });
    });

    it('403 for a member, 404 for a missing or malformed id', async () => {
      const member403 = await http()
        .get('/api/v1/admin/payments')
        .set(memberAuth)
        .expect(403);
      expect(member403.body.error.code).toBe('FORBIDDEN');
      await http()
        .get(`/api/v1/admin/payments/${MISSING}`)
        .set(adminAuth)
        .expect(404);
      await http()
        .get('/api/v1/admin/payments/nope')
        .set(adminAuth)
        .expect(404);
    });
  });

  describe('/admin/point-packages', () => {
    it('list (inactive too), create 201, edit 200; past payments keep their snapshot', async () => {
      const paymentId = (await buy().expect(201)).body.payment.id as string;

      const created = await http()
        .post('/api/v1/admin/point-packages')
        .set(adminAuth)
        .send({
          code: 'MEGA',
          nameAr: 'ضخمة',
          nameEn: 'Mega',
          points: 1500,
          priceCents: 11000,
          currency: 'USD',
          isActive: false,
        })
        .expect(201);
      expect(created.body).toMatchObject({
        code: 'MEGA',
        isActive: false,
        sortOrder: 0,
      });

      const list = await http()
        .get('/api/v1/admin/point-packages')
        .set(adminAuth)
        .expect(200);
      expect(list.body.data.map((p: { code: string }) => p.code)).toContain(
        'MEGA',
      );
      const publicList = await http().get('/api/v1/point-packages').expect(200);
      expect(
        publicList.body.data.map((p: { code: string }) => p.code),
      ).not.toContain('MEGA');

      const edited = await http()
        .patch(`/api/v1/admin/point-packages/${STARTER}`)
        .set(adminAuth)
        .send({ points: 250, priceCents: 2200 })
        .expect(200);
      expect(edited.body).toMatchObject({ points: 250, priceCents: 2200 });
      const payment = await http()
        .get(`/api/v1/payments/${paymentId}`)
        .set(memberAuth)
        .expect(200);
      expect(payment.body).toMatchObject({ points: 220, priceCents: 2000 });

      // ADM-11: both writes are in the admin actions log.
      expect(await adminActions(dataSource)).toMatchObject([
        {
          action: 'POINT_PACKAGE_CREATED',
          target_type: 'point_package',
          target_id: created.body.id,
          details: { values: { code: 'MEGA', points: 1500 } },
        },
        {
          action: 'POINT_PACKAGE_UPDATED',
          target_id: STARTER,
          details: {
            changes: {
              points: { before: 220, after: 250 },
              priceCents: { before: 2000, after: 2200 },
            },
          },
        },
      ]);
    });

    it('409 ALREADY_EXISTS for a taken code, 400 for bad input, 404 for a missing or malformed id, 403 for a member', async () => {
      const taken = await http()
        .post('/api/v1/admin/point-packages')
        .set(adminAuth)
        .send({
          code: 'STARTER',
          nameAr: 'بداية',
          nameEn: 'Starter two',
          points: 10,
          priceCents: 100,
          currency: 'USD',
        })
        .expect(409);
      expect(taken.body.error.code).toBe('ALREADY_EXISTS');
      expect(await adminActions(dataSource)).toEqual([]); // rolled back with it

      await http()
        .patch(`/api/v1/admin/point-packages/${STARTER}`)
        .set(adminAuth)
        .send({ points: 0 })
        .expect(400);
      await http()
        .patch(`/api/v1/admin/point-packages/${MISSING}`)
        .set(adminAuth)
        .send({ points: 5 })
        .expect(404);
      await http()
        .patch('/api/v1/admin/point-packages/nope')
        .set(adminAuth)
        .send({ points: 5 })
        .expect(404);
      await http()
        .get('/api/v1/admin/point-packages')
        .set(memberAuth)
        .expect(403);
    });
  });
});
