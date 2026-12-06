import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AuthTokensService } from '../src/auth/auth-tokens.service.js';
import { Notification } from '../src/notifications/notification.entity.js';
import { NotificationsCleanupJob } from '../src/notifications/notifications-cleanup.job.js';
import { NotificationsService } from '../src/notifications/notifications.service.js';
import { User } from '../src/users/user.entity.js';
import { createAuthTestApp } from './helpers/auth.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';
import { insertUser } from './helpers/test-db.js';

describe('Notifications', () => {
  let app: INestApplication;
  let database: DataSource;
  let notifications: NotificationsService;
  const base = '/api/v1/notifications';
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createAuthTestApp(new MemoryMailTransport());
    database = app.get(DataSource);
    notifications = app.get(NotificationsService);
  });

  afterAll(async () => app?.close());

  async function auth(user: User) {
    const { accessToken } = await app
      .get(AuthTokensService)
      .issueAccess(user.id);
    return { Authorization: `Bearer ${accessToken}` };
  }

  it('paginates, localizes, and filters only the current member’s notifications', async () => {
    const user = await insertUser(database, {
      emailVerifiedAt: null,
      phone: null,
    });
    const other = await insertUser(database);
    const repo = database.getRepository(Notification);
    const bookingId = randomUUID();
    const older = await repo.save(
      repo.create({
        userId: user.id,
        type: 'BADGE_APPROVED',
        data: {},
        createdAt: new Date('2026-01-01'),
        readAt: new Date(),
      }),
    );
    const newer = await repo.save(
      repo.create({
        userId: user.id,
        type: 'BOOKING_ACCEPTED',
        data: { bookingId },
        createdAt: new Date('2026-01-02'),
      }),
    );
    await notifications.notify(null, {
      userId: other.id,
      type: 'PAYMENT_FAILED',
      data: {},
    });
    const headers = await auth(user);

    const first = await http()
      .get(base)
      .set(headers)
      .set('Accept-Language', 'en-US')
      .query({ pageSize: 1 })
      .expect(200);
    expect(first.body).toMatchObject({
      data: [
        {
          id: newer.id,
          title: 'Booking accepted',
          target: { kind: 'BOOKING', id: bookingId },
          readAt: null,
        },
      ],
      meta: { page: 1, pageSize: 1, total: 2 },
      unreadCount: 1,
    });
    const second = await http()
      .get(base)
      .set(headers)
      .query({ page: 2, pageSize: 1 })
      .expect(200);
    expect(second.body.data).toMatchObject([
      { id: older.id, title: 'تم قبول طلب التوثيق' },
    ]);
    const unread = await http()
      .get(base)
      .set(headers)
      .query({ status: 'unread' })
      .expect(200);
    expect(unread.body).toMatchObject({
      data: [{ id: newer.id }],
      meta: { total: 1 },
      unreadCount: 1,
    });
    await http()
      .get(`${base}/unread-count`)
      .set(headers)
      .expect(200, { unreadCount: 1 });
    await http().get(base).set(headers).query({ pageSize: 51 }).expect(400);
    await http().get(base).set(headers).query({ status: 'alll' }).expect(400);
  });

  it('marks one and all as read without changing the first read time or other users', async () => {
    const user = await insertUser(database);
    const other = await insertUser(database);
    const headers = await auth(user);
    const repo = database.getRepository(Notification);
    const [one, two, foreign] = await repo.save(
      repo.create([
        { userId: user.id, type: 'BADGE_APPROVED', data: {} },
        { userId: user.id, type: 'BADGE_REMOVED', data: {} },
        { userId: other.id, type: 'BADGE_APPROVED', data: {} },
      ]),
    );
    const unowned = await http().post(`${base}/${foreign.id}/read`).set(headers).expect(404);
    const missing = await http().post(`${base}/${randomUUID()}/read`).set(headers).expect(404);
    expect(unowned.body).toEqual(missing.body);
    await http().post(`${base}/not-a-uuid/read`).set(headers).expect(404);
    const reads = await Promise.all([
      http().post(`${base}/${one.id}/read`).set(headers).expect(200),
      http().post(`${base}/${one.id}/read`).set(headers).expect(200),
    ]);
    expect(reads[0].body.readAt).toEqual(reads[1].body.readAt);
    expect(reads[0].body.readAt).toEqual(expect.any(String));
    await http()
      .post(`${base}/read-all`)
      .set(headers)
      .expect(200, { updated: 1 });
    await http()
      .post(`${base}/read-all`)
      .set(headers)
      .expect(200, { updated: 0 });
    expect((await repo.findOneByOrFail({ id: two.id })).readAt).toBeInstanceOf(
      Date,
    );
    expect((await repo.findOneByOrFail({ id: foreign.id })).readAt).toBeNull();
    await http()
      .get(`${base}/unread-count`)
      .set(headers)
      .expect(200, { unreadCount: 0 });
  });

  it('requires authentication on every route', async () => {
    await http().get(base).expect(401);
    await http().get(`${base}/unread-count`).expect(401);
    await http().post(`${base}/read-all`).expect(401);
    await http().post(`${base}/${randomUUID()}/read`).expect(401);
  });

  it('rolls back with its caller and recovers from a failing insert using a savepoint', async () => {
    const user = await insertUser(database);
    const valid = {
      userId: user.id,
      type: 'PAYMENT_FAILED',
      data: {},
    } as const;
    await expect(
      database.transaction(async (manager) => {
        await notifications.notify(manager, valid);
        expect(await manager.countBy(Notification, { userId: user.id })).toBe(
          1,
        );
        throw new Error('rollback caller');
      }),
    ).rejects.toThrow('rollback caller');
    expect(await notifications.countUnread(user.id)).toBe(0);

    await database.transaction(async (manager) => {
      await manager.update(
        User,
        { id: user.id },
        { bio: 'Written before savepoint' },
      );
      await notifications.notify(manager, { ...valid, userId: randomUUID() }); // FK violation
      await notifications.notify(manager, valid);
      await manager.update(
        User,
        { id: user.id },
        { city: 'Written after savepoint' },
      );
    });
    expect(
      await database.getRepository(User).findOneByOrFail({ id: user.id }),
    ).toMatchObject({
      bio: 'Written before savepoint',
      city: 'Written after savepoint',
    });
    expect(await notifications.countUnread(user.id)).toBe(1);
  });

  it('purges old read rows, caps per member, and can run twice', async () => {
    const user = await insertUser(database);
    const other = await insertUser(database);
    const repo = database.getRepository(Notification);
    const now = new Date();
    const old = new Date(now.getTime() - 120 * 24 * 60 * 60 * 1000);
    const [staleRead, staleUnread] = await repo.save(
      repo.create([
        {
          userId: other.id,
          type: 'BADGE_REMOVED',
          data: {},
          createdAt: old,
          readAt: now,
        },
        { userId: other.id, type: 'BADGE_REMOVED', data: {}, createdAt: old },
      ]),
    );
    await repo.insert(
      Array.from({ length: 201 }, (_, offset) => ({
        userId: user.id,
        type: 'BADGE_APPROVED',
        data: {},
        createdAt: new Date(now.getTime() - offset * 1000),
      })),
    );

    const cleanup = app.get(NotificationsCleanupJob);
    await app
      .get(SchedulerRegistry)
      .getCronJob('purge-old-notifications')
      .fireOnTick();
    expect(await repo.findOneBy({ id: staleRead.id })).toBeNull();
    expect(await repo.findOneBy({ id: staleUnread.id })).not.toBeNull();
    const listNewest = () =>
      repo.find({
        where: { userId: user.id },
        order: { createdAt: 'DESC' },
      });
    const rows = await listNewest();
    expect(rows).toHaveLength(200);
    expect(rows.at(-1)?.createdAt).toEqual(new Date(now.getTime() - 199_000));

    await cleanup.run(now);
    expect(await listNewest()).toEqual(rows);
    expect(await repo.findOneBy({ id: staleUnread.id })).not.toBeNull();
  });
});
