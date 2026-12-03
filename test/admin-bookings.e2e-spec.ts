import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Booking } from '../src/bookings/booking.entity.js';
import type { BookingStatus } from '../src/bookings/bookings.constants.js';
import { Dispute } from '../src/disputes/dispute.entity.js';
import { Service } from '../src/services/service.entity.js';
import type { User } from '../src/users/user.entity.js';
import { signIn, type Auth } from './helpers/admin.js';
import { createAuthTestApp } from './helpers/auth.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';
import { insertUser, resetDatabase } from './helpers/test-db.js';

const LANGUAGES = '5e0c7a10-0000-4000-8000-000000000001';
const MISSING = '00000000-0000-4000-8000-000000000000';
const NOTE = 'Free on weekday evenings, want IELTS speaking practice.';

describe('Admin bookings (e2e, ADM-09)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let admin: User;
  let adminAuth: Auth;
  let reem: User;
  let samer: User;
  let lina: User;
  let serviceA: Service;
  let serviceB: Service;
  const http = () => request(app.getHttpServer());

  const addService = (providerId: string, title: string) => {
    const repo = dataSource.getRepository(Service);
    return repo.save(
      repo.create({
        providerId,
        categoryId: LANGUAGES,
        title,
        description: 'A service used by the admin bookings tests, long enough.',
        type: 'SESSION',
        durationMinutes: 60,
        level: 'INTERMEDIATE',
        mode: 'ONLINE',
        pricePoints: 100,
        suggestedPoints: 100,
      }),
    );
  };

  /** A booking row, straight in the database; `ageMinutes` orders them. */
  const addBooking = async (
    receiver: User,
    service: Service,
    status: BookingStatus,
    ageMinutes: number,
  ): Promise<string> => {
    const repo = dataSource.getRepository(Booking);
    const saved = await repo.save(
      repo.create({
        serviceId: service.id,
        receiverId: receiver.id,
        providerId: service.providerId,
        categoryId: LANGUAGES,
        serviceTitle: service.title,
        serviceType: 'SESSION',
        durationMinutes: 60,
        pricePoints: 100,
        note: NOTE,
        status,
        expiresAt: new Date(Date.now() + 48 * 3600 * 1000),
      }),
    );
    await dataSource.query(
      `UPDATE "bookings" SET "created_at" = now() - make_interval(mins => $2) WHERE "id" = $1`,
      [saved.id, ageMinutes],
    );
    return saved.id;
  };

  const list = async (query: Record<string, string> = {}) => {
    const res = await http()
      .get('/api/v1/admin/bookings')
      .query(query)
      .set(adminAuth)
      .expect(200);
    return res.body as {
      data: Array<{ id: string } & Record<string, unknown>>;
      meta: Record<string, number>;
    };
  };

  beforeAll(async () => {
    app = await createAuthTestApp(new MemoryMailTransport());
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(dataSource);
    admin = await insertUser(dataSource, { fullName: 'Boss', role: 'ADMIN' });
    adminAuth = await signIn(app, admin);
    reem = await insertUser(dataSource, { fullName: 'Reem' });
    samer = await insertUser(dataSource, {
      fullName: 'Samer',
      pointsAvailable: 300,
    });
    lina = await insertUser(dataSource, { fullName: 'Lina' });
    serviceA = await addService(reem.id, 'IELTS speaking practice');
    serviceB = await addService(lina.id, 'Guitar basics');
  });

  describe('GET /admin/bookings', () => {
    it('every booking newest first; filters by status, either side, service, and together', async () => {
      const oldest = await addBooking(samer, serviceA, 'COMPLETED', 30);
      const middle = await addBooking(lina, serviceA, 'PENDING', 20);
      const newest = await addBooking(samer, serviceB, 'PENDING', 10);

      const all = await list();
      expect(all.meta).toEqual({ page: 1, pageSize: 20, total: 3 });
      expect(all.data.map((b) => b.id)).toEqual([newest, middle, oldest]);
      expect(all.data[0]).toEqual({
        id: newest,
        status: 'PENDING',
        serviceTitle: 'Guitar basics',
        serviceType: 'SESSION',
        pricePoints: 100,
        receiver: expect.objectContaining({ id: samer.id, fullName: 'Samer' }),
        provider: expect.objectContaining({ id: lina.id, fullName: 'Lina' }),
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });
      expect(all.data[0].receiver).not.toHaveProperty('email');

      const ids = async (query: Record<string, string>) =>
        (await list(query)).data.map((b) => b.id);
      expect(await ids({ status: 'PENDING' })).toEqual([newest, middle]);
      // Lina is the receiver of one and the provider of another.
      expect(await ids({ userId: lina.id })).toEqual([newest, middle]);
      expect(await ids({ serviceId: serviceA.id })).toEqual([middle, oldest]);
      expect(
        await ids({
          userId: samer.id,
          status: 'PENDING',
          serviceId: serviceB.id,
        }),
      ).toEqual([newest]);
      expect(await ids({ userId: MISSING })).toEqual([]);

      const page2 = await list({ page: '2', pageSize: '2' });
      expect(page2.data.map((b) => b.id)).toEqual([oldest]);
      expect(page2.meta).toEqual({ page: 2, pageSize: 2, total: 3 });
    });

    it('a bad filter is 400; members get 403', async () => {
      for (const query of ['status=OPEN', 'userId=nope', 'serviceId=1']) {
        const res = await http()
          .get(`/api/v1/admin/bookings?${query}`)
          .set(adminAuth)
          .expect(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }
      await http()
        .get('/api/v1/admin/bookings')
        .set(await signIn(app, samer))
        .expect(403);
    });
  });

  describe('GET /admin/bookings/{id}', () => {
    it('every booking field, both sides with contacts, the history with actors; no member-only fields', async () => {
      // Through the real routes, so the history is real: created, then
      // cancelled by the suspension of the provider (an ADMIN actor).
      const id = (
        await http()
          .post('/api/v1/bookings')
          .set(await signIn(app, samer))
          .send({ serviceId: serviceA.id, note: NOTE })
          .expect(201)
      ).body.id as string;
      await http()
        .post(`/api/v1/admin/users/${reem.id}/suspend`)
        .set(adminAuth)
        .send({ reason: 'Repeated no-shows reported.' })
        .expect(200);

      const res = await http()
        .get(`/api/v1/admin/bookings/${id}`)
        .set(adminAuth)
        .expect(200);
      expect(res.body).toMatchObject({
        id,
        status: 'CANCELLED',
        serviceId: serviceA.id,
        serviceTitle: 'IELTS speaking practice',
        categoryId: LANGUAGES,
        durationMinutes: 60,
        pricePoints: 100,
        note: NOTE,
        cancelledBy: 'SYSTEM',
        cancelReason: 'The member was suspended',
        deliveryLinks: [],
        disputeId: null,
        receiver: { id: samer.id, email: samer.email, phone: samer.phone },
        provider: { id: reem.id, email: reem.email, phone: reem.phone },
      });
      expect(res.body.events).toEqual([
        expect.objectContaining({
          action: 'CREATED',
          fromStatus: null,
          toStatus: 'PENDING',
          actorRole: 'RECEIVER',
          actor: expect.objectContaining({ id: samer.id }),
        }),
        expect.objectContaining({
          action: 'CANCELLED',
          fromStatus: 'PENDING',
          toStatus: 'CANCELLED',
          actorRole: 'ADMIN',
          actor: expect.objectContaining({ id: admin.id }),
          note: 'The member was suspended',
        }),
      ]);
      for (const field of ['allowedActions', 'myRole', 'otherParty']) {
        expect(res.body).not.toHaveProperty(field);
      }
    });

    it('shows the dispute id of a disputed booking', async () => {
      const id = await addBooking(samer, serviceA, 'DISPUTED', 5);
      const repo = dataSource.getRepository(Dispute);
      const dispute = await repo.save(
        repo.create({
          bookingId: id,
          openedBy: samer.id,
          reason: 'POOR_QUALITY',
          description: 'The session did not cover what was promised at all.',
        }),
      );
      const res = await http()
        .get(`/api/v1/admin/bookings/${id}`)
        .set(adminAuth)
        .expect(200);
      expect(res.body.disputeId).toBe(dispute.id);
    });

    it('404 for an unknown or malformed id; members get 403', async () => {
      for (const id of [MISSING, 'nope']) {
        const res = await http()
          .get(`/api/v1/admin/bookings/${id}`)
          .set(adminAuth)
          .expect(404);
        expect(res.body.error.code).toBe('NOT_FOUND');
      }
      const id = await addBooking(samer, serviceA, 'PENDING', 1);
      await http()
        .get(`/api/v1/admin/bookings/${id}`)
        .set(await signIn(app, samer))
        .expect(403);
    });
  });
});
