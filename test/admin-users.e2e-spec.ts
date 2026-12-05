import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Service } from '../src/services/service.entity.js';
import { User } from '../src/users/user.entity.js';
import { adminActions, signIn, type Auth } from './helpers/admin.js';
import { createAuthTestApp, registerMember } from './helpers/auth.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';
import { notificationRecipients } from './helpers/notifications.js';
import { insertUser, reloadUser, resetDatabase } from './helpers/test-db.js';

const LANGUAGES = '5e0c7a10-0000-4000-8000-000000000001';
const MISSING = '00000000-0000-4000-8000-000000000000';
const NOTE = 'Free on weekday evenings, want IELTS speaking practice.';
const REASON = 'Repeated no-shows reported in disputes.';

describe('Admin members (e2e, ADM-05, ADM-06)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const mail = new MemoryMailTransport();
  let admin: User;
  let adminAuth: Auth;
  const http = () => request(app.getHttpServer());

  /** A 100-point session service, straight in the database. */
  const addService = async (providerId: string, title: string) => {
    const repo = dataSource.getRepository(Service);
    return repo.save(
      repo.create({
        providerId,
        categoryId: LANGUAGES,
        title,
        description: 'A service used by the admin members tests, long enough.',
        type: 'SESSION',
        durationMinutes: 60,
        level: 'INTERMEDIATE',
        mode: 'ONLINE',
        pricePoints: 100,
        suggestedPoints: 100,
      }),
    );
  };

  const book = async (receiver: User, serviceId: string) =>
    (
      await http()
        .post('/api/v1/bookings')
        .set(await signIn(app, receiver))
        .send({ serviceId, note: NOTE })
        .expect(201)
    ).body.id as string;

  const bookingRow = async (id: string) =>
    (
      (await dataSource.query(
        `SELECT "status", "cancelled_by", "cancel_reason" FROM "bookings" WHERE "id" = $1`,
        [id],
      )) as Array<Record<string, unknown>>
    )[0];

  const balance = async (user: User) => {
    const u = await reloadUser(dataSource, user.id);
    return [u.pointsAvailable, u.pointsHeld];
  };

  const suspend = (userId: string, reason = REASON, auth = adminAuth) =>
    http()
      .post(`/api/v1/admin/users/${userId}/suspend`)
      .set(auth)
      .send({ reason });

  beforeAll(async () => {
    app = await createAuthTestApp(mail);
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(dataSource);
    mail.clear();
    admin = await insertUser(dataSource, { fullName: 'Boss', role: 'ADMIN' });
    adminAuth = await signIn(app, admin);
  });

  describe('GET /admin/users and /admin/users/{id}', () => {
    it('searches name, email and phone; filters status and role; newest first', async () => {
      const reem = await insertUser(dataSource, {
        fullName: 'Reem Haddad',
        email: 'reem.h@example.com',
        phone: '+962791234567',
      });
      const samer = await insertUser(dataSource, {
        fullName: 'Samer Odeh',
        status: 'SUSPENDED',
      });

      const ids = async (query: Record<string, string>) => {
        const res = await http()
          .get('/api/v1/admin/users')
          .query(query)
          .set(adminAuth)
          .expect(200);
        return res.body.data.map((u: { id: string }) => u.id);
      };
      expect(await ids({})).toEqual([samer.id, reem.id, admin.id]);
      expect(await ids({ q: 'haddad' })).toEqual([reem.id]);
      expect(await ids({ q: 'REEM.H@' })).toEqual([reem.id]);
      expect(await ids({ q: '791234567' })).toEqual([reem.id]);
      expect(await ids({ status: 'SUSPENDED' })).toEqual([samer.id]);
      expect(await ids({ role: 'ADMIN' })).toEqual([admin.id]);
      expect(await ids({ q: '100%' })).toEqual([]);

      const res = await http()
        .get('/api/v1/admin/users?pageSize=1')
        .set(adminAuth)
        .expect(200);
      expect(res.body.meta).toEqual({ page: 1, pageSize: 1, total: 3 });
      expect(res.body.data[0]).toMatchObject({
        id: samer.id,
        fullName: 'Samer Odeh',
        role: 'USER',
        status: 'SUSPENDED',
        emailVerified: true,
        pointsAvailable: 0,
        pointsHeld: 0,
        hasVerifiedBadge: false,
        lastLoginAt: null,
      });
    });

    it('a bad filter is 400; members get 403', async () => {
      const bad = await http()
        .get('/api/v1/admin/users?status=BANNED')
        .set(adminAuth)
        .expect(400);
      expect(bad.body.error.code).toBe('VALIDATION_ERROR');
      const member = await insertUser(dataSource);
      await http()
        .get('/api/v1/admin/users')
        .set(await signIn(app, member))
        .expect(403);
    });

    it('details: profile, balances, counts, last transactions; 404 for unknown or malformed', async () => {
      const reem = await insertUser(dataSource, { fullName: 'Reem' });
      const res = await http()
        .get(`/api/v1/admin/users/${reem.id}`)
        .set(adminAuth)
        .expect(200);
      expect(res.body).toMatchObject({
        id: reem.id,
        status: 'ACTIVE',
        suspendedReason: null,
        suspendedAt: null,
        activeServicesCount: 0,
        bookingsAsReceiverCount: 0,
        bookingsAsProviderCount: 0,
        recentTransactions: [],
      });
      for (const id of [MISSING, 'nope']) {
        await http()
          .get(`/api/v1/admin/users/${id}`)
          .set(adminAuth)
          .expect(404);
      }
    });
  });

  describe('POST /admin/users/{id}/suspend and /unsuspend', () => {
    it('suspends: PENDING bookings on both sides cancelled with full refunds, others kept, logged, emailed', async () => {
      const reem = await insertUser(dataSource, {
        fullName: 'Reem',
        pointsAvailable: 300,
      });
      const samer = await insertUser(dataSource, {
        fullName: 'Samer',
        pointsAvailable: 300,
      });
      const lina = await insertUser(dataSource, {
        fullName: 'Lina',
        pointsAvailable: 300,
      });
      const ziad = await insertUser(dataSource, { fullName: 'Ziad' });
      const reemService = await addService(reem.id, 'IELTS speaking practice');
      const ziadService = await addService(ziad.id, 'Guitar basics');

      const pendingAsProvider = await book(samer, reemService.id);
      const accepted = await book(lina, reemService.id);
      await http()
        .post(`/api/v1/bookings/${accepted}/accept`)
        .set(await signIn(app, reem))
        .expect(200);
      const pendingAsReceiver = await book(reem, ziadService.id);
      // The setup emails are sent in the background: wait for all of them
      // (2 requests to Reem, Lina's acceptance, 1 request to Ziad) before
      // clearing, or a late one lands after the clear and is counted below.
      await vi.waitFor(() => {
        expect(mail.to(reem.email)).toHaveLength(2);
        expect(mail.to(lina.email)).toHaveLength(1);
        expect(mail.to(ziad.email)).toHaveLength(1);
      });
      mail.clear();

      const res = await suspend(reem.id).expect(200);
      expect(res.body).toMatchObject({
        id: reem.id,
        status: 'SUSPENDED',
        suspendedReason: REASON,
      });
      expect(typeof res.body.suspendedAt).toBe('string');

      for (const id of [pendingAsProvider, pendingAsReceiver]) {
        expect(await bookingRow(id)).toEqual({
          status: 'CANCELLED',
          cancelled_by: 'SYSTEM',
          cancel_reason: 'The member was suspended',
        });
      }
      expect((await bookingRow(accepted)).status).toBe('ACCEPTED');
      expect(await balance(samer)).toEqual([300, 0]); // refunded
      expect(await balance(reem)).toEqual([300, 0]); // refunded as receiver
      expect(await balance(lina)).toEqual([200, 100]); // ACCEPTED: still held

      const [event] = (await dataSource.query(
        `SELECT "action", "actor_id", "actor_role" FROM "booking_events"
          WHERE "booking_id" = $1 ORDER BY "created_at" DESC LIMIT 1`,
        [pendingAsProvider],
      )) as Array<Record<string, unknown>>;
      expect(event).toEqual({
        action: 'CANCELLED',
        actor_id: admin.id,
        actor_role: 'ADMIN',
      });

      const [log] = await adminActions(dataSource);
      expect(log).toMatchObject({
        admin_id: admin.id,
        action: 'USER_SUSPENDED',
        target_type: 'user',
        target_id: reem.id,
        details: { reason: REASON },
      });
      expect((log.details.cancelledBookingIds as string[]).sort()).toEqual(
        [pendingAsProvider, pendingAsReceiver].sort(),
      );

      // SRV-11: the services hide by themselves.
      const search = await http().get('/api/v1/services').expect(200);
      expect(search.body.data.map((s: { id: string }) => s.id)).toEqual([
        ziadService.id,
      ]);

      // The other sides hear about it; the suspended member doesn't.
      await vi.waitFor(() => {
        expect(mail.to(samer.email)).toHaveLength(1);
        expect(mail.to(ziad.email)).toHaveLength(1);
      });
      expect(mail.to(samer.email)[0].text).toContain(
        "because the other member's account was suspended",
      );
      expect(mail.to(samer.email)[0].text).toContain('100 points are back');
      expect(mail.to(ziad.email)[0].text).not.toContain('points are back');
      expect(mail.to(reem.email)).toEqual([]);
      expect(await notificationRecipients(dataSource, 'BOOKING_CANCELLED', { reason: 'SUSPENSION' }))
        .toEqual([samer.email, ziad.email].sort((a, b) => a.localeCompare(b)));

      const again = await suspend(reem.id).expect(409);
      expect(again.body.error.code).toBe('INVALID_STATE_TRANSITION');
    });

    it('4.4: the old access token stops at once, refresh tokens are revoked, login says ACCOUNT_SUSPENDED', async () => {
      const { email, tokens } = await registerMember(app);
      const member = await dataSource
        .getRepository(User)
        .findOneByOrFail({ email });
      const bearer = { Authorization: `Bearer ${tokens.accessToken}` };
      await http().get('/api/v1/wallet').set(bearer).expect(200);

      await suspend(member.id).expect(200);

      // Every refresh token is revoked by the suspension itself.
      const [{ alive }] = (await dataSource.query(
        `SELECT count(*)::int AS "alive" FROM "refresh_tokens"
          WHERE "user_id" = $1 AND "revoked_at" IS NULL`,
        [member.id],
      )) as Array<{ alive: number }>;
      expect(alive).toBe(0);

      // JwtAuth reloads the member on every request and refuses a suspended one.
      const stopped = await http()
        .get('/api/v1/wallet')
        .set(bearer)
        .expect(401);
      expect(stopped.body.error.code).toBe('INVALID_TOKEN');
      // Refresh tokens are revoked, so refresh is a plain 401 and the app
      // learns the reason at the next login (AUTH-15).
      const refused = await http()
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: tokens.refreshToken })
        .expect(401);
      expect(refused.body.error.code).toBe('INVALID_TOKEN');
      const login = await http()
        .post('/api/v1/auth/login')
        .send({ email, password: 'Secret123' })
        .expect(403);
      expect(login.body.error.code).toBe('ACCOUNT_SUSPENDED');

      // Unsuspended: the old refresh token stays dead; logging in works again.
      await http()
        .post(`/api/v1/admin/users/${member.id}/unsuspend`)
        .set(adminAuth)
        .expect(200);
      await http()
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: tokens.refreshToken })
        .expect(401);
      await http()
        .post('/api/v1/auth/login')
        .send({ email, password: 'Secret123' })
        .expect(200);
    });

    it('is one transaction: when a refund fails, nothing changes', async () => {
      const reem = await insertUser(dataSource, { fullName: 'Reem' });
      const samer = await insertUser(dataSource, {
        fullName: 'Samer',
        pointsAvailable: 300,
      });
      const bookingId = await book(samer, (await addService(reem.id, 'X')).id);
      // Break the hold so the refund can't apply (held would go below 0).
      await dataSource.query(
        `UPDATE "users" SET "points_held" = 0 WHERE "id" = $1`,
        [samer.id],
      );

      const res = await suspend(reem.id);
      expect(res.status).not.toBe(200);
      expect((await reloadUser(dataSource, reem.id)).status).toBe('ACTIVE');
      expect((await bookingRow(bookingId)).status).toBe('PENDING');
      expect(await adminActions(dataSource)).toEqual([]);
    });

    it('403 for an admin (self or another), 400 for a short reason, 404 unknown, 403 for members', async () => {
      const other = await insertUser(dataSource, { role: 'ADMIN' });
      for (const id of [admin.id, other.id]) {
        const res = await suspend(id).expect(403);
        expect(res.body.error.code).toBe('FORBIDDEN');
      }
      const member = await insertUser(dataSource);
      const short = await suspend(member.id, 'bad').expect(400);
      expect(short.body.error.code).toBe('VALIDATION_ERROR');
      await suspend(MISSING).expect(404);
      await suspend(member.id, REASON, await signIn(app, member)).expect(403);
      expect(await adminActions(dataSource)).toEqual([]);
    });

    it('unsuspends: ACTIVE again, reason cleared, logged; services show again; twice is 409', async () => {
      const reem = await insertUser(dataSource, { fullName: 'Reem' });
      const service = await addService(reem.id, 'IELTS speaking practice');
      await suspend(reem.id).expect(200);

      const res = await http()
        .post(`/api/v1/admin/users/${reem.id}/unsuspend`)
        .set(adminAuth)
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'ACTIVE',
        suspendedReason: null,
        suspendedAt: null,
      });
      const logs = await adminActions(dataSource);
      expect(logs.map((l) => l.action)).toEqual([
        'USER_SUSPENDED',
        'USER_UNSUSPENDED',
      ]);
      expect(logs[1].details).toMatchObject({ suspendedReason: REASON });

      const search = await http().get('/api/v1/services').expect(200);
      expect(search.body.data.map((s: { id: string }) => s.id)).toEqual([
        service.id,
      ]);

      const again = await http()
        .post(`/api/v1/admin/users/${reem.id}/unsuspend`)
        .set(adminAuth)
        .expect(409);
      expect(again.body.error.code).toBe('INVALID_STATE_TRANSITION');
      await http()
        .post(`/api/v1/admin/users/${MISSING}/unsuspend`)
        .set(adminAuth)
        .expect(404);
    });
  });

  describe('POST /admin/users/{id}/points-adjustment', () => {
    const adjust = (userId: string, body: object, auth = adminAuth) =>
      http()
        .post(`/api/v1/admin/users/${userId}/points-adjustment`)
        .set(auth)
        .send(body);

    it('adds and removes points as ADMIN_ADJUSTMENT, with the admin and the reason, logged', async () => {
      const reem = await insertUser(dataSource, {
        fullName: 'Reem',
        pointsAvailable: 30,
        status: 'SUSPENDED', // allowed: chargebacks (PAY-R6)
      });
      const added = await adjust(reem.id, {
        amount: 20,
        reason: 'Compensation for a technical problem.',
      }).expect(200);
      expect(added.body).toMatchObject({
        type: 'ADMIN_ADJUSTMENT',
        availableChange: 20,
        heldChange: 0,
        availableAfter: 50,
        heldAfter: 0,
        bookingId: null,
        paymentId: null,
        note: 'Compensation for a technical problem.',
      });
      expect(added.body).not.toHaveProperty('createdBy');

      const removed = await adjust(reem.id, {
        amount: -50,
        reason: 'Chargeback on a points purchase.',
      }).expect(200);
      expect(removed.body.availableAfter).toBe(0);

      const rows = (await dataSource.query(
        `SELECT "created_by" FROM "wallet_transactions" WHERE "user_id" = $1`,
        [reem.id],
      )) as Array<{ created_by: string }>;
      expect(rows.map((r) => r.created_by)).toEqual([admin.id, admin.id]);
      expect(await adminActions(dataSource)).toMatchObject([
        {
          action: 'POINTS_ADJUSTED',
          target_type: 'user',
          target_id: reem.id,
          details: { amount: 20, transactionId: added.body.id },
        },
        { action: 'POINTS_ADJUSTED', details: { amount: -50 } },
      ]);
    });

    it('never below 0: 422 with pointsNeeded, and nothing written', async () => {
      const reem = await insertUser(dataSource, { pointsAvailable: 30 });
      const res = await adjust(reem.id, {
        amount: -50,
        reason: 'Chargeback on a points purchase.',
      }).expect(422);
      expect(res.body.error).toMatchObject({
        code: 'INSUFFICIENT_POINTS',
        details: [{ field: 'pointsNeeded', value: 20 }],
      });
      expect(await balance(reem)).toEqual([30, 0]);
      expect(await adminActions(dataSource)).toEqual([]);
    });

    it('400 for 0 or a short reason, 403 for your own points or a member, 404 unknown', async () => {
      const reem = await insertUser(dataSource);
      for (const body of [
        { amount: 0, reason: 'Nothing at all here.' },
        { amount: 1.5, reason: 'Half a point given.' },
        { amount: 5, reason: 'bad' },
      ]) {
        const res = await adjust(reem.id, body).expect(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }
      const self = await adjust(admin.id, {
        amount: 100,
        reason: 'A gift for myself.',
      }).expect(403);
      expect(self.body.error.code).toBe('FORBIDDEN');
      await adjust(
        reem.id,
        { amount: 100, reason: 'A gift for myself.' },
        await signIn(app, reem),
      ).expect(403);
      await adjust(MISSING, { amount: 5, reason: 'Five points given.' }).expect(
        404,
      );
    });
  });
});
