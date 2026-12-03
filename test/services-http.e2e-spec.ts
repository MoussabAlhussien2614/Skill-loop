import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { AuthTokensService } from '../src/auth/auth-tokens.service.js';
import { MailTransport } from '../src/mail/mail.transport.js';
import type { User } from '../src/users/user.entity.js';
import { insertUser, resetDatabase } from './helpers/test-db.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';

const LANGUAGES = '5e0c7a10-0000-4000-8000-000000000001';
const MISSING = '00000000-0000-4000-8000-000000000000';

/** English, 60 min, Intermediate: suggested 100, allowed 80-120. */
const sessionBody = {
  categoryId: LANGUAGES,
  title: 'IELTS speaking practice',
  description: 'One hour of real IELTS speaking questions with feedback.',
  type: 'SESSION',
  durationMinutes: 60,
  level: 'INTERMEDIATE',
  mode: 'ONLINE',
  pricePoints: 100,
};

describe('Services routes (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let member: User;
  let auth: { Authorization: string };
  const http = () => request(app.getHttpServer());

  const signIn = async (user: User) => {
    const { accessToken } = await app
      .get(AuthTokensService)
      .issueAccess(user.id);
    return { Authorization: `Bearer ${accessToken}` };
  };
  const createService = async () =>
    (
      await http()
        .post('/api/v1/services')
        .set(auth)
        .send(sessionBody)
        .expect(201)
    ).body as { id: string };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailTransport)
      .useValue(new MemoryMailTransport())
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    dataSource = app.get(DataSource);
  });

  afterAll(() => app.close());

  beforeEach(async () => {
    await resetDatabase(dataSource);
    member = await insertUser(dataSource);
    auth = await signIn(member);
  });

  describe('POST /services', () => {
    it('201: creates the service and returns giftPoints for the first one', async () => {
      const res = await http()
        .post('/api/v1/services')
        .set(auth)
        .send(sessionBody)
        .expect(201);

      expect(res.body).toMatchObject({
        status: 'ACTIVE',
        pricePoints: 100,
        suggestedPoints: 100,
        giftPoints: 80,
        provider: { id: member.id },
      });
      expect(typeof res.body.createdAt).toBe('string');
    });

    it('403 EMAIL_NOT_VERIFIED for a member without a verified email', async () => {
      const unverified = await insertUser(dataSource, {
        emailVerifiedAt: null,
      });

      const res = await http()
        .post('/api/v1/services')
        .set(await signIn(unverified))
        .send(sessionBody)
        .expect(403);
      expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    });

    it('422 PRICE_OUT_OF_RANGE, and 400 VALIDATION_ERROR naming a field of the other type', async () => {
      const price = await http()
        .post('/api/v1/services')
        .set(auth)
        .send({ ...sessionBody, pricePoints: 200 })
        .expect(422);
      expect(price.body.error).toMatchObject({
        code: 'PRICE_OUT_OF_RANGE',
        details: [{ field: 'pricePoints' }],
      });

      const fields = await http()
        .post('/api/v1/services')
        .set(auth)
        .send({ ...sessionBody, deliveryDays: 3 })
        .expect(400);
      expect(fields.body.error).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [{ field: 'deliveryDays' }],
      });
    });

    it('400 VALIDATION_ERROR naming an unknown key in the body (strict body)', async () => {
      const res = await http()
        .post('/api/v1/services')
        .set(auth)
        .send({ ...sessionBody, color: 'red' })
        .expect(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details[0]).toEqual({
        field: 'color',
        message: 'Unknown field',
      });
    });

    it('401 UNAUTHENTICATED without a token', async () => {
      const res = await http()
        .post('/api/v1/services')
        .send(sessionBody)
        .expect(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });
  });

  describe('GET /services', () => {
    it('200 without login: active ServiceCards with page meta', async () => {
      await createService();

      const res = await http()
        .get('/api/v1/services')
        .query({ q: 'ielts', type: 'SESSION' })
        .expect(200);

      expect(res.body.meta).toEqual({ page: 1, pageSize: 20, total: 1 });
      expect(res.body.data[0]).toMatchObject({
        title: 'IELTS speaking practice',
        category: { id: LANGUAGES },
      });
      expect(res.body.data[0]).not.toHaveProperty('description');
    });

    it('400 VALIDATION_ERROR for minPrice above maxPrice', async () => {
      const res = await http()
        .get('/api/v1/services')
        .query({ minPrice: 300, maxPrice: 100 })
        .expect(400);
      expect(res.body.error).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [{ field: 'maxPrice' }],
      });
    });
  });

  describe('GET /services/{id}', () => {
    it('200 without login', async () => {
      const { id } = await createService();

      const res = await http().get(`/api/v1/services/${id}`).expect(200);
      expect(res.body).toMatchObject({ id, status: 'ACTIVE' });
      expect(res.body).not.toHaveProperty('giftPoints');
    });

    it('404 NOT_FOUND for an unknown or malformed id', async () => {
      expect(
        (await http().get(`/api/v1/services/${MISSING}`).expect(404)).body.error
          .code,
      ).toBe('NOT_FOUND');
      await http().get('/api/v1/services/not-a-uuid').expect(404);
    });
  });

  describe('PATCH /services/{id}', () => {
    it('200: edits the service', async () => {
      const { id } = await createService();

      const res = await http()
        .patch(`/api/v1/services/${id}`)
        .set(auth)
        .send({ title: 'IELTS speaking (band 7+)', pricePoints: 120 })
        .expect(200);
      expect(res.body).toMatchObject({
        title: 'IELTS speaking (band 7+)',
        pricePoints: 120,
      });
    });

    it('403 FORBIDDEN for another member, 400 for a type change, 409 once archived', async () => {
      const { id } = await createService();
      const stranger = await signIn(await insertUser(dataSource));

      const forbidden = await http()
        .patch(`/api/v1/services/${id}`)
        .set(stranger)
        .send({ title: 'Not my service' })
        .expect(403);
      expect(forbidden.body.error.code).toBe('FORBIDDEN');

      const typeChange = await http()
        .patch(`/api/v1/services/${id}`)
        .set(auth)
        .send({ type: 'DELIVERABLE' })
        .expect(400);
      expect(typeChange.body.error.details).toEqual([
        expect.objectContaining({ field: 'type' }),
      ]);

      await http()
        .patch(`/api/v1/services/${id}/status`)
        .set(auth)
        .send({ status: 'ARCHIVED' })
        .expect(200);
      const archived = await http()
        .patch(`/api/v1/services/${id}`)
        .set(auth)
        .send({ title: 'Edited after archive' })
        .expect(409);
      expect(archived.body.error.code).toBe('INVALID_STATE_TRANSITION');
    });
  });

  describe('PATCH /services/{id}/status', () => {
    it('200: pauses the service, which leaves search', async () => {
      const { id } = await createService();

      const res = await http()
        .patch(`/api/v1/services/${id}/status`)
        .set(auth)
        .send({ status: 'PAUSED' })
        .expect(200);
      expect(res.body.status).toBe('PAUSED');
      expect(
        (await http().get('/api/v1/services').expect(200)).body.meta.total,
      ).toBe(0);
    });

    it('409 INVALID_STATE_TRANSITION for ACTIVE -> ACTIVE', async () => {
      const { id } = await createService();

      const res = await http()
        .patch(`/api/v1/services/${id}/status`)
        .set(auth)
        .send({ status: 'ACTIVE' })
        .expect(409);
      expect(res.body.error.code).toBe('INVALID_STATE_TRANSITION');
    });
  });

  describe('GET /me/services', () => {
    it('200: my services in every status', async () => {
      const { id } = await createService();
      await http()
        .patch(`/api/v1/services/${id}/status`)
        .set(auth)
        .send({ status: 'PAUSED' })
        .expect(200);

      const res = await http().get('/api/v1/me/services').set(auth).expect(200);
      expect(res.body).toMatchObject({
        data: [{ id, status: 'PAUSED' }],
        meta: { total: 1 },
      });
    });

    it('401 UNAUTHENTICATED without a token', async () => {
      const res = await http().get('/api/v1/me/services').expect(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });
  });
});
