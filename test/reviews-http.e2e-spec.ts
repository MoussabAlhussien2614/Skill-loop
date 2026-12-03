import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { AuthTokensService } from '../src/auth/auth-tokens.service.js';
import { MailTransport } from '../src/mail/mail.transport.js';
import { Service } from '../src/services/service.entity.js';
import type { User } from '../src/users/user.entity.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';
import { insertUser, resetDatabase } from './helpers/test-db.js';

const LANGUAGES = '5e0c7a10-0000-4000-8000-000000000001';
const MISSING = '00000000-0000-4000-8000-000000000000';
const NOTE = 'Free on weekday evenings, want IELTS speaking practice.';

type Auth = { Authorization: string };

describe('Reviews routes (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let provider: User;
  let receiver: User;
  let providerAuth: Auth;
  let receiverAuth: Auth;
  let adminAuth: Auth;
  let serviceId: string;
  const http = () => request(app.getHttpServer());

  const signIn = async (user: User): Promise<Auth> => {
    const { accessToken } = await app
      .get(AuthTokensService)
      .issueAccess(user.id);
    return { Authorization: `Bearer ${accessToken}` };
  };

  /** A COMPLETED booking through the real routes. */
  const completedBooking = async () => {
    const id = (
      await http()
        .post('/api/v1/bookings')
        .set(receiverAuth)
        .send({ serviceId, note: NOTE })
        .expect(201)
    ).body.id as string;
    for (const [action, auth] of [
      ['accept', providerAuth],
      ['deliver', providerAuth],
      ['confirm', receiverAuth],
    ] as const) {
      await http()
        .post(`/api/v1/bookings/${id}/${action}`)
        .set(auth)
        .expect(200);
    }
    return id;
  };

  const review = (bookingId: string, body: object, auth = receiverAuth) =>
    http().post(`/api/v1/bookings/${bookingId}/review`).set(auth).send(body);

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

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(dataSource);
    provider = await insertUser(dataSource, { fullName: 'Reem' });
    receiver = await insertUser(dataSource, {
      fullName: 'Samer',
      pointsAvailable: 300,
    });
    providerAuth = await signIn(provider);
    receiverAuth = await signIn(receiver);
    adminAuth = await signIn(
      await insertUser(dataSource, { fullName: 'Boss', role: 'ADMIN' }),
    );
    const repo = dataSource.getRepository(Service);
    serviceId = (
      await repo.save(
        repo.create({
          providerId: provider.id,
          categoryId: LANGUAGES,
          title: 'IELTS speaking practice',
          description: 'A service used by the reviews route tests.',
          type: 'SESSION',
          durationMinutes: 60,
          level: 'INTERMEDIATE',
          mode: 'ONLINE',
          pricePoints: 100,
          suggestedPoints: 100,
        }),
      )
    ).id;
  });

  describe('POST /bookings/{id}/review', () => {
    it('201 Review; the booking then shows myReviewSubmitted and no REVIEW action', async () => {
      const bookingId = await completedBooking();

      const res = await review(bookingId, {
        rating: 5,
        comment: 'Very patient and well prepared.',
      }).expect(201);

      expect(Object.keys(res.body).sort()).toEqual(
        [
          'bookingId',
          'comment',
          'createdAt',
          'id',
          'rating',
          'reviewer',
          'reviewerRole',
          'serviceId',
        ].sort(),
      );
      expect(res.body).toMatchObject({
        bookingId,
        serviceId,
        reviewerRole: 'RECEIVER',
        reviewer: { id: receiver.id, fullName: 'Samer' },
        rating: 5,
      });
      const booking = await http()
        .get(`/api/v1/bookings/${bookingId}`)
        .set(receiverAuth)
        .expect(200);
      expect(booking.body).toMatchObject({
        myReviewSubmitted: true,
        allowedActions: [],
      });
    });

    it('409 ALREADY_REVIEWED, 400 for a bad rating, 401 without login', async () => {
      const bookingId = await completedBooking();
      await review(bookingId, { rating: 4 }).expect(201);

      const again = await review(bookingId, { rating: 5 }).expect(409);
      expect(again.body.error.code).toBe('ALREADY_REVIEWED');

      const bad = await review(bookingId, { rating: 6 }, providerAuth).expect(
        400,
      );
      expect(bad.body.error.code).toBe('VALIDATION_ERROR');
      expect(bad.body.error.details[0].field).toBe('rating');

      await http()
        .post(`/api/v1/bookings/${bookingId}/review`)
        .send({ rating: 5 })
        .expect(401);
    });
  });

  describe('GET /users/{id}/reviews', () => {
    it('200 without login: the reviews the member received', async () => {
      const bookingId = await completedBooking();
      await review(bookingId, { rating: 4 }).expect(201);

      const res = await http()
        .get(`/api/v1/users/${provider.id}/reviews`)
        .expect(200);

      expect(res.body.meta).toEqual({ page: 1, pageSize: 20, total: 1 });
      expect(res.body.data[0]).toMatchObject({ rating: 4 });
      expect(res.body.data[0]).not.toHaveProperty('isHidden');
    });

    it('404 for an unknown member', async () => {
      const res = await http()
        .get(`/api/v1/users/${MISSING}/reviews`)
        .expect(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('GET /services/{id}/reviews', () => {
    it("200 without login: the receivers' reviews of the service", async () => {
      const bookingId = await completedBooking();
      await review(bookingId, { rating: 5 }).expect(201);
      await review(bookingId, { rating: 3 }, providerAuth).expect(201);

      const res = await http()
        .get(`/api/v1/services/${serviceId}/reviews?pageSize=5`)
        .expect(200);

      expect(res.body.meta).toEqual({ page: 1, pageSize: 5, total: 1 });
      expect(res.body.data[0]).toMatchObject({
        reviewerRole: 'RECEIVER',
        rating: 5,
      });
    });

    it('404 for an unknown service', async () => {
      const res = await http()
        .get(`/api/v1/services/${MISSING}/reviews`)
        .expect(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('PATCH /admin/reviews/{id}', () => {
    it('200 AdminReview; the hidden review leaves the list and the rating', async () => {
      const bookingId = await completedBooking();
      const id = (await review(bookingId, { rating: 2 }).expect(201)).body
        .id as string;

      const res = await http()
        .patch(`/api/v1/admin/reviews/${id}`)
        .set(adminAuth)
        .send({ isHidden: true })
        .expect(200);

      expect(res.body).toMatchObject({ id, isHidden: true, rating: 2 });
      const list = await http()
        .get(`/api/v1/users/${provider.id}/reviews`)
        .expect(200);
      expect(list.body.meta.total).toBe(0);
      const service = await http()
        .get(`/api/v1/services/${serviceId}`)
        .expect(200);
      expect(service.body).toMatchObject({ ratingAvg: 0, ratingCount: 0 });
    });

    it('403 for a member, 404 for an unknown review, 400 without isHidden', async () => {
      const bookingId = await completedBooking();
      const id = (await review(bookingId, { rating: 2 }).expect(201)).body
        .id as string;

      const member = await http()
        .patch(`/api/v1/admin/reviews/${id}`)
        .set(providerAuth)
        .send({ isHidden: true })
        .expect(403);
      expect(member.body.error.code).toBe('FORBIDDEN');

      await http()
        .patch(`/api/v1/admin/reviews/${MISSING}`)
        .set(adminAuth)
        .send({ isHidden: true })
        .expect(404);
      await http()
        .patch(`/api/v1/admin/reviews/${id}`)
        .set(adminAuth)
        .send({})
        .expect(400);
    });
  });
});
