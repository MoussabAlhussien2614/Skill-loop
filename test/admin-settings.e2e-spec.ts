import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { SETTING_KEYS } from '../src/settings/settings.schemas.js';
import { adminActions, signIn, type Auth } from './helpers/admin.js';
import { createAuthTestApp } from './helpers/auth.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';
import { insertUser, resetDatabase } from './helpers/test-db.js';

const LANGUAGES = '5e0c7a10-0000-4000-8000-000000000001';

describe('Admin settings (e2e, ADM-10)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let adminId: string;
  let adminAuth: Auth;
  let memberAuth: Auth;
  const http = () => request(app.getHttpServer());

  /** Puts the values back: settings rows survive resetDatabase as they are. */
  const restore = (values: Record<string, unknown>) =>
    http().patch('/api/v1/admin/settings').set(adminAuth).send(values);

  beforeAll(async () => {
    app = await createAuthTestApp(new MemoryMailTransport());
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(dataSource);
    const admin = await insertUser(dataSource, { role: 'ADMIN' });
    adminId = admin.id;
    adminAuth = await signIn(app, admin);
    memberAuth = await signIn(app, await insertUser(dataSource));
  });

  it('GET: every contract key with the SRS 18 defaults; members get 403', async () => {
    const res = await http()
      .get('/api/v1/admin/settings')
      .set(adminAuth)
      .expect(200);
    expect(Object.keys(res.body)).toEqual(SETTING_KEYS);
    expect(res.body).toMatchObject({
      welcome_points: 150,
      'services.session_durations': [60, 120],
      'pricing.level_multiplier': {
        BEGINNER: 1,
        INTERMEDIATE: 1.25,
        EXPERT: 1.5,
      },
      'limits.max_profile_categories': 10,
      'auth.access_token_minutes': 15,
    });
    expect(res.body).not.toHaveProperty('limits.max_skills_per_kind');

    const forbidden = await http()
      .get('/api/v1/admin/settings')
      .set(memberAuth)
      .expect(403);
    expect(forbidden.body.error.code).toBe('FORBIDDEN');
  });

  it('PATCH: changes only the keys sent, logs before / after once, and new actions use it', async () => {
    try {
      const res = await http()
        .patch('/api/v1/admin/settings')
        .set(adminAuth)
        .send({
          'pricing.provider_adjust_percent': 10,
          'services.session_durations': [60, 90, 120],
          welcome_points: 150, // unchanged: not logged
        })
        .expect(200);
      expect(res.body['pricing.provider_adjust_percent']).toBe(10);
      expect(res.body['services.session_durations']).toEqual([60, 90, 120]);
      expect(res.body['booking.pending_expiry_hours']).toBe(48);

      const [row] = (await dataSource.query(
        `SELECT "updated_by" FROM "settings" WHERE "key" = 'pricing.provider_adjust_percent'`,
      )) as Array<{ updated_by: string }>;
      expect(row.updated_by).toBe(adminId);

      expect(await adminActions(dataSource)).toEqual([
        {
          admin_id: adminId,
          action: 'SETTINGS_UPDATED',
          target_type: 'settings',
          target_id: null,
          details: {
            changes: {
              'pricing.provider_adjust_percent': { before: 20, after: 10 },
              'services.session_durations': {
                before: [60, 120],
                after: [60, 90, 120],
              },
            },
          },
        },
      ]);

      // The next quote reads the new values: 90 minutes is allowed, ±10%.
      const quote = await http()
        .get('/api/v1/pricing/quote')
        .query({
          categoryId: LANGUAGES,
          type: 'SESSION',
          durationMinutes: 90,
          level: 'BEGINNER',
        })
        .set(memberAuth)
        .expect(200);
      expect(quote.body).toMatchObject({
        suggested: 120,
        minAllowed: 108,
        maxAllowed: 132,
      });
    } finally {
      await restore({
        'pricing.provider_adjust_percent': 20,
        'services.session_durations': [60, 120],
      }).expect(200);
    }
  });

  it('PATCH: limits.max_profile_categories is accepted (min 1); the old skills key is 400', async () => {
    try {
      const res = await http()
        .patch('/api/v1/admin/settings')
        .set(adminAuth)
        .send({ 'limits.max_profile_categories': 12 })
        .expect(200);
      expect(res.body['limits.max_profile_categories']).toBe(12);

      for (const body of [
        { 'limits.max_profile_categories': 0 },
        { 'limits.max_skills_per_kind': 10 },
      ]) {
        const bad = await http()
          .patch('/api/v1/admin/settings')
          .set(adminAuth)
          .send(body)
          .expect(400);
        expect(bad.body.error.details).toEqual([
          expect.objectContaining({ field: Object.keys(body)[0] }),
        ]);
      }
    } finally {
      await restore({ 'limits.max_profile_categories': 10 }).expect(200);
    }
  });

  it('PATCH: the same values again change and log nothing', async () => {
    await http()
      .patch('/api/v1/admin/settings')
      .set(adminAuth)
      .send({ welcome_points: 150 })
      .expect(200);
    await http()
      .patch('/api/v1/admin/settings')
      .set(adminAuth)
      .send({})
      .expect(200);
    expect(await adminActions(dataSource)).toEqual([]);
  });

  it('PATCH: a wrong value or an unknown key is 400 and nothing changes', async () => {
    for (const body of [
      { 'services.session_durations': [] },
      { 'review.window_days': 0 },
      { 'welcome.points': 5 },
      { 'pricing.level_multiplier': { BEGINNER: 1 } },
    ]) {
      const res = await http()
        .patch('/api/v1/admin/settings')
        .set(adminAuth)
        .send(body)
        .expect(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    const unknown = await http()
      .patch('/api/v1/admin/settings')
      .set(adminAuth)
      .send({ 'welcome.points': 5 })
      .expect(400);
    expect(unknown.body.error.details).toEqual([
      { field: 'welcome.points', message: 'Unknown field' },
    ]);

    const res = await http()
      .get('/api/v1/admin/settings')
      .set(adminAuth)
      .expect(200);
    expect(res.body['review.window_days']).toBe(14);
    expect(await adminActions(dataSource)).toEqual([]);
  });

  it('PATCH: members get 403', async () => {
    await http()
      .patch('/api/v1/admin/settings')
      .set(memberAuth)
      .send({ welcome_points: 1 })
      .expect(403);
  });
});
