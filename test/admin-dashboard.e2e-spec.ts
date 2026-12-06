import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AdminDashboardService } from '../src/admin-dashboard/admin-dashboard.service.js';
import { Booking } from '../src/bookings/booking.entity.js';
import type { BookingStatus } from '../src/bookings/bookings.constants.js';
import { Category } from '../src/categories/category.entity.js';
import { Service } from '../src/services/service.entity.js';
import type { User } from '../src/users/user.entity.js';
import {
  WalletService,
  type BalanceChange,
} from '../src/wallet/wallet.service.js';
import { signIn, type Auth } from './helpers/admin.js';
import { createAuthTestApp } from './helpers/auth.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';
import { insertUser, resetDatabase } from './helpers/test-db.js';

const LANGUAGES = '5e0c7a10-0000-4000-8000-000000000001';
const MUSIC = '5e0c7a10-0000-4000-8000-000000000005';
const STARTER = '7a1e5c00-0000-4000-8000-000000000001';
const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date('2030-02-02T12:34:56.789Z');
const daysAgo = (days: number, offset = 0) =>
  new Date(NOW.getTime() - days * DAY_MS + offset);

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

  const addEvent = (
    bookingId: string,
    action: string,
    from: BookingStatus | null,
    to: BookingStatus,
    at: Date,
  ) =>
    dataSource.query(
      `INSERT INTO booking_events (booking_id, action, from_status, to_status, actor_role, created_at)
     VALUES ($1, $2, $3, $4, 'SYSTEM', $5)`,
      [bookingId, action, from, to, at],
    );

  const addWalletMovement = async (change: BalanceChange, at: Date) => {
    const wallet = app.get(WalletService);
    const transaction = await dataSource.transaction((manager) =>
      wallet.apply(manager, change),
    );
    await dataSource.query(
      'UPDATE wallet_transactions SET created_at = $2 WHERE id = $1',
      [transaction.id, at],
    );
  };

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

  const dashboardAt = () => app.get(AdminDashboardService).get(NOW);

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
    const response = await dashboard();
    expect(response).toMatchObject({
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
      completionRate: 0,
      newBookings7d: 0,
    });
    expect(Object.keys(response.trends as object).sort()).toEqual([
      'activeMembers30d',
      'completionRate',
      'newBookings7d',
      'openDisputes',
      'pointsInCirculation',
      'pointsPerActiveMember',
    ]);
    const fixed = await dashboardAt();
    expect(fixed.trends.completionRate).toEqual({
      changePercent: 0,
      sentiment: 'neutral',
      points: Array.from({ length: 30 }, (_, index) => ({
        date: daysAgo(29 - index)
          .toISOString()
          .slice(0, 10),
        value: 0,
      })),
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

    expect(await dashboard()).toMatchObject({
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
      completionRate: 50,
      newBookings7d: 3,
    });
  });

  it('uses the rolling seven-day boundaries and deduplicates members across both sides', async () => {
    const first = await insertUser(dataSource);
    const second = await insertUser(dataSource);
    const third = await insertUser(dataSource);
    const firstService = await addService(first.id);
    const secondService = await addService(second.id);
    await addBooking(second, firstService, 'DECLINED', daysAgo(32));
    await addBooking(second, firstService, 'DECLINED', daysAgo(7, -1));
    await addBooking(first, secondService, 'CANCELLED', daysAgo(7));
    await addBooking(third, firstService, 'DECLINED', daysAgo(1));
    await addBooking(second, firstService, 'COMPLETED', NOW);
    await addBooking(second, firstService, 'COMPLETED', daysAgo(0, 1));

    const response = await dashboardAt();
    expect(response.newBookings7d).toBe(3);
    expect(response.activeMembers30d).toBe(3);
    expect(response.trends.activeMembers30d).toMatchObject({
      changePercent: 50,
      sentiment: 'good',
    });
    expect(response.trends.newBookings7d).toMatchObject({
      changePercent: 200,
      sentiment: 'good',
    });
    expect(response.trends.newBookings7d?.points.at(0)).toEqual({
      date: '2030-01-04',
      value: 1,
    });
    expect(response.trends.newBookings7d?.points.at(-2)).toEqual({
      date: '2030-02-01',
      value: 3,
    });
    expect(response.trends.newBookings7d?.points.at(-1)).toEqual({
      date: '2030-02-02',
      value: 3,
    });
  });

  it('computes completion from the latest event at each UTC cutoff and omits broken history', async () => {
    const provider = await insertUser(dataSource);
    const receiver = await insertUser(dataSource);
    const service = await addService(provider.id);
    const created = async (status: BookingStatus, age: number) => {
      const id = await addBooking(receiver, service, status, daysAgo(age));
      await addEvent(id, 'CREATED', null, 'PENDING', daysAgo(age));
      return id;
    };
    const old = await created('COMPLETED', 38);
    await addEvent(old, 'ACCEPTED', 'PENDING', 'ACCEPTED', daysAgo(37));
    await addEvent(old, 'COMPLETED', 'ACCEPTED', 'COMPLETED', daysAgo(36));
    const completed = await created('COMPLETED', 10);
    await addEvent(completed, 'ACCEPTED', 'PENDING', 'ACCEPTED', daysAgo(9));
    await addEvent(completed, 'COMPLETED', 'ACCEPTED', 'COMPLETED', daysAgo(8));
    const cancelled = await created('CANCELLED', 10);
    await addEvent(
      cancelled,
      'CANCELLED',
      'PENDING',
      'CANCELLED',
      new Date('2030-01-28T00:00:00.000Z'),
    );
    const declined = await created('DECLINED', 10);
    await addEvent(declined, 'DECLINED', 'PENDING', 'DECLINED', daysAgo(6));
    const resolved = await created('RESOLVED', 5);
    await addEvent(resolved, 'ACCEPTED', 'PENDING', 'ACCEPTED', daysAgo(4));
    await addEvent(resolved, 'DISPUTED', 'ACCEPTED', 'DISPUTED', daysAgo(3));
    await addEvent(resolved, 'RESOLVED', 'DISPUTED', 'RESOLVED', daysAgo(1));

    const response = await dashboardAt();
    expect(response.completionRate).toBe(50);
    const trend = response.trends.completionRate;
    expect(trend).toMatchObject({ changePercent: -50, sentiment: 'bad' });
    expect(trend?.points).toContainEqual({ date: '2030-01-27', value: 100 });
    expect(trend?.points).toContainEqual({ date: '2030-01-28', value: 67 });
    expect(trend?.points.at(-1)).toEqual({ date: '2030-02-02', value: 50 });

    await dataSource.query(
      `DELETE FROM booking_events WHERE booking_id = $1 AND action = 'ACCEPTED'`,
      [resolved],
    );
    const incomplete = await dashboardAt();
    expect(incomplete.completionRate).toBe(50);
    expect(incomplete.trends).not.toHaveProperty('completionRate');
  });

  it('counts disputes only between opening and resolution and treats a decrease as good', async () => {
    const provider = await insertUser(dataSource);
    const receiver = await insertUser(dataSource);
    const service = await addService(provider.id);
    const first = await addBooking(receiver, service, 'RESOLVED', daysAgo(38));
    const second = await addBooking(receiver, service, 'RESOLVED', daysAgo(11));
    await dataSource.query(
      `INSERT INTO disputes (booking_id, opened_by, reason, description, status,
         decision, receiver_percent, resolved_by, created_at, resolved_at)
       VALUES ($1, $3, 'POOR_QUALITY', 'First dispute', 'RESOLVED', 'SPLIT', 50, $4, $5, $6),
              ($2, $3, 'POOR_QUALITY', 'Second dispute', 'RESOLVED', 'SPLIT', 50, $4, $7, $8)`,
      [
        first,
        second,
        receiver.id,
        admin.id,
        daysAgo(35),
        daysAgo(2),
        daysAgo(10),
        daysAgo(4),
      ],
    );
    const response = await dashboardAt();
    expect(response.openDisputes).toBe(0);
    const trend = response.trends.openDisputes;
    expect(trend).toMatchObject({ changePercent: -100, sentiment: 'good' });
    expect(trend?.points).toContainEqual({ date: '2030-01-22', value: 1 });
    expect(trend?.points).toContainEqual({ date: '2030-01-23', value: 2 });
    expect(trend?.points).toContainEqual({ date: '2030-01-29', value: 1 });
    expect(trend?.points).toContainEqual({ date: '2030-01-31', value: 0 });
  });

  it('omits a trend with a zero baseline and a positive current value', async () => {
    const receiver = await insertUser(dataSource);
    const provider = await insertUser(dataSource);
    await addBooking(
      receiver,
      await addService(provider.id),
      'PENDING',
      daysAgo(1),
    );
    const response = await dashboardAt();
    expect(response.newBookings7d).toBe(1);
    expect(response.activeMembers30d).toBe(2);
    expect(response.trends).not.toHaveProperty('newBookings7d');
    expect(response.trends).not.toHaveProperty('activeMembers30d');
  });

  it('rebuilds circulation from a reconciled ledger and keeps holds neutral', async () => {
    const receiver = await insertUser(dataSource);
    const provider = await insertUser(dataSource);
    const service = await addService(provider.id);
    await addBooking(receiver, service, 'DECLINED', daysAgo(36));
    const bookingId = await addBooking(
      receiver,
      service,
      'PENDING',
      daysAgo(5),
    );
    await addWalletMovement(
      { userId: receiver.id, type: 'ADMIN_ADJUSTMENT', availableChange: 100 },
      daysAgo(35),
    );
    await addWalletMovement(
      {
        userId: receiver.id,
        bookingId,
        type: 'BOOKING_HOLD',
        availableChange: -50,
        heldChange: 50,
      },
      daysAgo(5),
    );
    await addWalletMovement(
      { userId: receiver.id, type: 'ADMIN_ADJUSTMENT', availableChange: 20 },
      daysAgo(1),
    );

    const response = await dashboardAt();
    expect(response.pointsInCirculation).toBe(120);
    expect(response.pointsPerActiveMember).toBe(60);
    expect(response.trends.pointsInCirculation).toMatchObject({
      changePercent: 20,
      sentiment: 'neutral',
    });
    expect(response.trends.pointsInCirculation?.points).toEqual(
      expect.arrayContaining([
        { date: '2030-01-27', value: 100 },
        { date: '2030-01-28', value: 100 },
      ]),
    );
    expect(response.trends.pointsPerActiveMember).toMatchObject({
      changePercent: 20,
      sentiment: 'neutral',
    });
    expect(response.trends.pointsPerActiveMember?.points).toEqual(
      expect.arrayContaining([
        { date: '2030-01-27', value: 0 },
        { date: '2030-01-28', value: 50 },
      ]),
    );

    // The total still matches the ledger, but neither account reconciles.
    await dataSource.query(
      'UPDATE users SET points_available = points_available - 10 WHERE id = $1',
      [receiver.id],
    );
    await dataSource.query(
      'UPDATE users SET points_available = 10 WHERE id = $1',
      [provider.id],
    );
    const incomplete = await dashboardAt();
    expect(incomplete.pointsInCirculation).toBe(120);
    expect(incomplete.pointsPerActiveMember).toBe(60);
    expect(incomplete.trends).not.toHaveProperty('pointsInCirculation');
    expect(incomplete.trends).not.toHaveProperty('pointsPerActiveMember');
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
