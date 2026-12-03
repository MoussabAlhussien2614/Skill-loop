import { PasswordHasher } from '@nestjs/authentication';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import {
  type MailMessage,
  MailTransport,
} from './../src/mail/mail.transport.js';

class SilentMailTransport extends MailTransport {
  send(_message: MailMessage): Promise<void> {
    return Promise.resolve();
  }
}

const LANGUAGES_ID = '5e0c7a10-0000-4000-8000-000000000001';
const unique = () => Math.random().toString(36).slice(2, 10);

describe('Pricing v1.3 (e2e)', () => {
  let app: INestApplication;
  let accessToken: string;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailTransport)
      .useValue(new SilentMailTransport())
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    const res = await http()
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Pricing Member',
        email: `p-${unique()}@example.com`,
        phone: `+9627${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
        password: 'Secret123',
        passwordConfirmation: 'Secret123',
      })
      .expect(201);
    accessToken = res.body.tokens.accessToken as string;
  });

  afterAll(() => app.close());

  it('the migration resets every seeded category to 80 / 120 / 60 / 500 (SRS 6.4)', async () => {
    const rows = (await app
      .get(DataSource)
      .query(
        `SELECT DISTINCT base_rate, base_points, min_points, max_points FROM categories WHERE id::text LIKE '5e0c7a10-%'`,
      )) as unknown[];
    expect(rows).toEqual([
      { base_rate: 80, base_points: 120, min_points: 60, max_points: 500 },
    ]);
  });

  it('GET /categories is public (CAT-01)', async () => {
    const res = await http().get('/api/v1/categories').expect(200);
    expect(res.body.data.length).toBeGreaterThanOrEqual(10);
    // the pricing factors stay private
    expect(res.body.data[0]).not.toHaveProperty('baseRate');
  });

  it('GET /pricing/quote needs a signed-in member (SRS 6.5)', async () => {
    const res = await http()
      .get('/api/v1/pricing/quote')
      .query({
        categoryId: LANGUAGES_ID,
        type: 'DELIVERABLE',
        complexity: 'SIMPLE',
      })
      .expect(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('quotes from the database settings and category values (SRS 7.5 example)', async () => {
    const res = await http()
      .get('/api/v1/pricing/quote')
      .set('Authorization', `Bearer ${accessToken}`)
      .query({
        categoryId: LANGUAGES_ID,
        type: 'SESSION',
        durationMinutes: 60,
        level: 'INTERMEDIATE',
      })
      .expect(200);

    expect(res.body).toEqual({
      suggested: 100,
      minAllowed: 80,
      maxAllowed: 120,
      categoryMin: 60,
      categoryMax: 500,
    });
  });

  it('refuses a 90-minute session (setting services.session_durations = 60, 120)', async () => {
    const res = await http()
      .get('/api/v1/pricing/quote')
      .set('Authorization', `Bearer ${accessToken}`)
      .query({
        categoryId: LANGUAGES_ID,
        type: 'SESSION',
        durationMinutes: 90,
        level: 'BEGINNER',
      })
      .expect(400);

    expect(res.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [
        { field: 'durationMinutes', message: 'Must be one of 60, 120' },
      ],
    });
  });
});
