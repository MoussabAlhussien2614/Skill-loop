import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Category } from '../src/categories/category.entity.js';
import { Service } from '../src/services/service.entity.js';
import type { User } from '../src/users/user.entity.js';
import { adminActions, signIn, type Auth } from './helpers/admin.js';
import { createAuthTestApp } from './helpers/auth.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';
import { insertUser, resetDatabase } from './helpers/test-db.js';

const LANGUAGES = '5e0c7a10-0000-4000-8000-000000000001';
const MUSIC = '5e0c7a10-0000-4000-8000-000000000005';
const MISSING = '00000000-0000-4000-8000-000000000000';

describe('Admin services (e2e, ADM-07)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let admin: User;
  let adminAuth: Auth;
  let memberAuth: Auth;
  const http = () => request(app.getHttpServer());

  /** A service row, straight in the database. */
  const addService = (
    providerId: string,
    overrides: Partial<Service> = {},
  ): Promise<Service> => {
    const repo = dataSource.getRepository(Service);
    return repo.save(
      repo.create({
        providerId,
        categoryId: LANGUAGES,
        title: 'IELTS speaking practice',
        description: 'A service used by the admin services tests, long enough.',
        type: 'DELIVERABLE',
        deliveryDays: 3,
        complexity: 'SIMPLE',
        pricePoints: 120,
        suggestedPoints: 120,
        ...overrides,
      }),
    );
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
    admin = await insertUser(dataSource, { role: 'ADMIN' });
    adminAuth = await signIn(app, admin);
    memberAuth = await signIn(app, await insertUser(dataSource));
  });

  afterEach(async () => {
    await dataSource
      .getRepository(Category)
      .update({ id: MUSIC }, { isActive: true });
  });

  it('GET: every status, suspended providers and inactive categories; filters; newest first', async () => {
    const reem = await insertUser(dataSource, { fullName: 'Reem' });
    const banned = await insertUser(dataSource, {
      fullName: 'Banned',
      status: 'SUSPENDED',
    });
    const active = await addService(reem.id, { title: 'Logo design' });
    const paused = await addService(reem.id, {
      title: 'Guitar basics',
      status: 'PAUSED',
      categoryId: MUSIC,
    });
    const hidden = await addService(banned.id, { title: 'Hidden one' });
    await dataSource
      .getRepository(Category)
      .update({ id: MUSIC }, { isActive: false });

    const all = await http()
      .get('/api/v1/admin/services')
      .set(adminAuth)
      .expect(200);
    expect(all.body.meta).toEqual({ page: 1, pageSize: 20, total: 3 });
    expect(all.body.data.map((s: { id: string }) => s.id)).toEqual([
      hidden.id,
      paused.id,
      active.id,
    ]);
    expect(all.body.data[1]).toMatchObject({
      status: 'PAUSED',
      category: { id: MUSIC, slug: 'music' },
      provider: { id: reem.id, fullName: 'Reem' },
      description: expect.any(String),
      suggestedPoints: 120,
    });

    const filter = async (query: Record<string, string>) =>
      (
        await http()
          .get('/api/v1/admin/services')
          .query(query)
          .set(adminAuth)
          .expect(200)
      ).body.data.map((s: { id: string }) => s.id);
    expect(await filter({ q: 'guitar' })).toEqual([paused.id]);
    expect(await filter({ status: 'ACTIVE', providerId: reem.id })).toEqual([
      active.id,
    ]);
    expect(await filter({ categoryId: MUSIC })).toEqual([paused.id]);
    expect(await filter({ q: '100%' })).toEqual([]);
  });

  it('GET: a bad filter is 400; members get 403', async () => {
    const bad = await http()
      .get('/api/v1/admin/services?categoryId=nope')
      .set(adminAuth)
      .expect(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
    await http().get('/api/v1/admin/services').set(memberAuth).expect(403);
  });

  it('archive: final, with the reason and the admin, logged, gone from search', async () => {
    const reem = await insertUser(dataSource, { fullName: 'Reem' });
    const service = await addService(reem.id, { status: 'PAUSED' });

    const res = await http()
      .post(`/api/v1/admin/services/${service.id}/archive`)
      .set(adminAuth)
      .send({ reason: 'Inappropriate content.' })
      .expect(200);
    expect(res.body).toMatchObject({ id: service.id, status: 'ARCHIVED' });

    const row = await dataSource
      .getRepository(Service)
      .findOneByOrFail({ id: service.id });
    expect(row).toMatchObject({
      archivedReason: 'Inappropriate content.',
      archivedBy: admin.id,
    });
    expect(await adminActions(dataSource)).toEqual([
      {
        admin_id: admin.id,
        action: 'SERVICE_ARCHIVED',
        target_type: 'service',
        target_id: service.id,
        details: { reason: 'Inappropriate content.', fromStatus: 'PAUSED' },
      },
    ]);

    const search = await http().get('/api/v1/services').expect(200);
    expect(search.body.data).toEqual([]);

    const again = await http()
      .post(`/api/v1/admin/services/${service.id}/archive`)
      .set(adminAuth)
      .send({ reason: 'Inappropriate content.' })
      .expect(409);
    expect(again.body.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(await adminActions(dataSource)).toHaveLength(1);
  });

  it('archive: a short reason is 400, an unknown service 404, members 403', async () => {
    const service = await addService((await insertUser(dataSource)).id);
    const short = await http()
      .post(`/api/v1/admin/services/${service.id}/archive`)
      .set(adminAuth)
      .send({ reason: 'bad' })
      .expect(400);
    expect(short.body.error.code).toBe('VALIDATION_ERROR');
    for (const id of [MISSING, 'nope']) {
      await http()
        .post(`/api/v1/admin/services/${id}/archive`)
        .set(adminAuth)
        .send({ reason: 'Inappropriate content.' })
        .expect(404);
    }
    await http()
      .post(`/api/v1/admin/services/${service.id}/archive`)
      .set(memberAuth)
      .send({ reason: 'Inappropriate content.' })
      .expect(403);
  });
});
