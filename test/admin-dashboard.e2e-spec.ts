import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Booking } from '../src/bookings/booking.entity.js';
import type { BookingStatus } from '../src/bookings/bookings.constants.js';
import { Category } from '../src/categories/category.entity.js';
import { Service } from '../src/services/service.entity.js';
import type { User } from '../src/users/user.entity.js';
import { signIn, type Auth } from './helpers/admin.js';
import { createAuthTestApp } from './helpers/auth.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';
import { insertUser, resetDatabase } from './helpers/test-db.js';

const LANGUAGES = '5e0c7a10-0000-4000-8000-000000000001';
const MUSIC = '5e0c7a10-0000-4000-8000-000000000005';
const STARTER = '7a1e5c00-0000-4000-8000-000000000001';
const DAY_MS = 24 * 60 * 60 * 1000;

const ZERO_STATUSES = {
  PENDING: 0,
  ACCEPTED: 0,
  DECLINED: 0,
  CANCELLED: 0,
  DELIVERED: 0,
  COMPLETED: 0,
  DISPUTED: 0,
  RESOLVED: 0,
};

describe('Admin dashboard (e2e, ADM-01)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let admin: User;
  let adminAuth: Auth;
  const http = () => request(app.getHttpServer());

  /** A moment in the previous UTC calendar month ("this month" is UTC, approved). */
  const lastMonth = () => {
    const now = new Date();
    return new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - DAY_MS,
    );
  };

  const addService = (providerId: string, overrides: Partial<Service> = {}) => {
    const repo = dataSource.getRepository(Service);
    return repo.save(
      repo.create({
        providerId,
        categoryId: LANGUAGES,
        title: 'A service',
        description: 'A service used by the dashboard tests, long enough.',
        type: 'SESSION',
        durationMinutes: 60,
        level: 'INTERMEDIATE',
        mode: 'ONLINE',
        pricePoints: 100,
        suggestedPoints: 100,
        ...overrides,
      }),
    );
  };

  const addBooking = async (
    receiver: User,
    service: Service,
    status: BookingStatus,
    createdAt = new Date(),
  ): Promise<string> => {
    const repo = dataSource.getRepository(Booking);
    const saved = await repo.save(
      repo.create({
        serviceId: service.id,
        receiverId: receiver.id,
        providerId: service.providerId,
        categoryId: service.categoryId,
        serviceTitle: service.title,
        serviceType: 'SESSION',
        durationMinutes: 60,
        pricePoints: 100,
        note: 'A booking row used by the dashboard tests.',
        status,
        expiresAt: new Date(Date.now() + 2 * DAY_MS),
      }),
    );
    await dataSource.query(
      `UPDATE "bookings" SET "created_at" = $2 WHERE "id" = $1`,
      [saved.id, createdAt],
    );
    return saved.id;
  };

  const addTransaction = (
    userId: string,
    type: string,
    amount: number,
    createdAt = new Date(),
  ) =>
    dataSource.query(
      `INSERT INTO "wallet_transactions"
         ("user_id", "type", "available_change", "held_change", "available_after", "held_after", "created_at")
       VALUES ($1, $2, $3, 0, $3, 0, $4)`,
      [userId, type, amount, createdAt],
    );

  const addPayment = (
    userId: string,
    status: string,
    points: number,
    priceCents: number,
    paidAt: Date | null,
  ) =>
    dataSource.query(
      `INSERT INTO "payments"
         ("user_id", "package_id", "points", "price_cents", "currency", "status", "gateway",
          "terms_accepted_at", "expires_at", "paid_at")
       VALUES ($1, $2, $3, $4, 'USD', $5, 'fake', now(), now() + interval '1 hour', $6)`,
      [userId, STARTER, points, priceCents, status, paidAt],
    );

  const dashboard = async () =>
    (await http().get('/api/v1/admin/dashboard').set(adminAuth).expect(200))
      .body as Record<string, unknown>;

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
  });

  afterEach(async () => {
    await dataSource
      .getRepository(Category)
      .update({ id: MUSIC }, { isActive: true });
  });

  it('an empty platform: zeros everywhere, all 8 statuses, no division by zero', async () => {
    expect(await dashboard()).toEqual({
      members: { total: 0, verified: 0, suspended: 0 },
      activeServices: 0,
      bookingsByStatus: ZERO_STATUSES,
      openDisputes: 0,
      pendingSuggestions: 0,
      pendingVerificationRequests: 0,
      giftPointsGiven: { thisMonth: 0, total: 0 },
      pointsSold: { thisMonth: 0, total: 0 },
      revenueCents: { thisMonth: 0, total: 0 },
      pointsInCirculation: 0,
      activeMembers30d: 0,
      pointsPerActiveMember: 0,
    });
  });

  it('counts every number exactly on a seeded platform', async () => {
    // Members (role USER only): 4 total, 3 verified (email + phone), 1 suspended.
    const reem = await insertUser(dataSource, {
      fullName: 'Reem',
      pointsAvailable: 300,
    });
    const samer = await insertUser(dataSource, {
      fullName: 'Samer',
      pointsAvailable: 200,
      pointsHeld: 100,
    });
    const lina = await insertUser(dataSource, {
      fullName: 'Lina',
      emailVerifiedAt: null,
      pointsAvailable: 50,
    });
    const omar = await insertUser(dataSource, {
      fullName: 'Omar',
      status: 'SUSPENDED',
    });
    await insertUser(dataSource, { fullName: 'No phone', phone: null }); // not verified
    await dataSource.query(
      `UPDATE "users" SET "points_available" = 7 WHERE "id" = $1`,
      [admin.id],
    ); // admins' points still circulate

    // Services: only the first is listed (active, active provider, active category).
    const listed = await addService(reem.id);
    const paused = await addService(reem.id, { status: 'PAUSED' });
    await addService(omar.id); // suspended provider
    await addService(reem.id, { categoryId: MUSIC });
    await dataSource
      .getRepository(Category)
      .update({ id: MUSIC }, { isActive: false });

    // Bookings: three in the last 30 days (Samer, Lina, Reem), one older (Omar).
    const disputed = await addBooking(samer, paused, 'DISPUTED');
    await addBooking(samer, listed, 'PENDING');
    await addBooking(lina, listed, 'COMPLETED');
    const resolved = await addBooking(
      omar,
      listed,
      'RESOLVED',
      new Date(Date.now() - 40 * DAY_MS),
    );

    // Disputes: one open, one resolved.
    await dataSource.query(
      `INSERT INTO "disputes" ("booking_id", "opened_by", "reason", "description") VALUES ($1, $2, 'POOR_QUALITY', 'Not what was promised.')`,
      [disputed, samer.id],
    );
    await dataSource.query(
      `INSERT INTO "disputes" ("booking_id", "opened_by", "reason", "description", "status", "decision", "receiver_percent", "resolved_by", "resolved_at")
       VALUES ($1, $2, 'NOT_DELIVERED', 'Never delivered.', 'RESOLVED', 'SPLIT', 50, $3, now())`,
      [resolved, omar.id, admin.id],
    );

    // Suggestions: two pending, one rejected. Badge requests: one pending, one rejected.
    await dataSource.query(
      `INSERT INTO "category_suggestions" ("name", "normalized_name", "status") VALUES
         ('Calligraphy', 'calligraphy', 'PENDING'), ('Origami', 'origami', 'PENDING'), ('Juggling', 'juggling', 'REJECTED')`,
    );
    await dataSource.query(
      `INSERT INTO "verification_requests" ("user_id", "links", "status") VALUES
         ($1, '[{"name":"Portfolio","url":"https://example.com"}]', 'PENDING'),
         ($2, '[{"name":"Portfolio","url":"https://example.com"}]', 'REJECTED')`,
      [reem.id, samer.id],
    );

    // Gifts: 150 this month + 80 last month. An adjustment is not a gift.
    await addTransaction(reem.id, 'WELCOME_BONUS', 150);
    await addTransaction(reem.id, 'FIRST_SERVICE_BONUS', 80, lastMonth());
    await addTransaction(samer.id, 'ADMIN_ADJUSTMENT', 999);

    // Payments: PAID this month and last month; FAILED and PENDING don't count.
    await addPayment(samer.id, 'PAID', 220, 2000, new Date());
    await addPayment(samer.id, 'PAID', 400, 3500, lastMonth());
    await addPayment(samer.id, 'FAILED', 600, 5000, null);
    await addPayment(lina.id, 'PENDING', 220, 2000, null);

    expect(await dashboard()).toEqual({
      members: { total: 5, verified: 3, suspended: 1 },
      activeServices: 1,
      bookingsByStatus: {
        ...ZERO_STATUSES,
        PENDING: 1,
        COMPLETED: 1,
        DISPUTED: 1,
        RESOLVED: 1,
      },
      openDisputes: 1,
      pendingSuggestions: 2,
      pendingVerificationRequests: 1,
      giftPointsGiven: { thisMonth: 150, total: 230 },
      pointsSold: { thisMonth: 220, total: 620 },
      revenueCents: { thisMonth: 2000, total: 5500 },
      pointsInCirculation: 657, // 300 + 200 + 100 + 50 + the admin's 7
      activeMembers30d: 3,
      pointsPerActiveMember: 219, // 657 / 3
    });
  });

  it('members get 403', async () => {
    const member = await insertUser(dataSource);
    const res = await http()
      .get('/api/v1/admin/dashboard')
      .set(await signIn(app, member))
      .expect(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});
