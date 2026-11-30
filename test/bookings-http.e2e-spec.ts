import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { AuthTokensService } from '../src/auth/auth-tokens.service.js';
import { Booking } from '../src/bookings/booking.entity.js';
import { MailTransport } from '../src/mail/mail.transport.js';
import { Service } from '../src/services/service.entity.js';
import type { User } from '../src/users/user.entity.js';
import { insertUser, resetDatabase } from './helpers/test-db.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';

const LANGUAGES = '5e0c7a10-0000-4000-8000-000000000001';
const MISSING = '00000000-0000-4000-8000-000000000000';
const NOTE = 'Free on weekday evenings, want IELTS speaking practice.';
const HOUR = 60 * 60 * 1000;

type Auth = { Authorization: string };

describe('Bookings and wallet routes (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let provider: User;
  let receiver: User;
  let providerAuth: Auth;
  let receiverAuth: Auth;
  const http = () => request(app.getHttpServer());

  const signIn = async (user: User): Promise<Auth> => {
    const { accessToken } = await app.get(AuthTokensService).issueAccess(user.id);
    return { Authorization: `Bearer ${accessToken}` };
  };
  const makeService = async (type: 'SESSION' | 'DELIVERABLE' = 'SESSION', pricePoints = 100) => {
    const repo = dataSource.getRepository(Service);
    const fields =
      type === 'SESSION'
        ? { durationMinutes: 60, level: 'INTERMEDIATE' as const, mode: 'ONLINE' as const }
        : { deliveryDays: 5, complexity: 'MEDIUM' as const };
    return repo.save(
      repo.create({
        providerId: provider.id,
        categoryId: LANGUAGES,
        title: type === 'SESSION' ? 'IELTS speaking practice' : 'Logo design',
        description: 'A service used by the bookings route tests.',
        type,
        pricePoints,
        suggestedPoints: pricePoints,
        ...fields,
      }),
    );
  };
  const createBooking = async (type: 'SESSION' | 'DELIVERABLE' = 'SESSION') => {
    const service = await makeService(type);
    const res = await http().post('/api/v1/bookings').set(receiverAuth).send({ serviceId: service.id, note: NOTE }).expect(201);
    return res.body.id as string;
  };
  const post = (path: string, auth: Auth, body?: object) => {
    const req = http().post(`/api/v1/bookings/${path}`).set(auth);
    return body === undefined ? req : req.send(body);
  };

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
    provider = await insertUser(dataSource, { fullName: 'Reem' });
    receiver = await insertUser(dataSource, { fullName: 'Samer', pointsAvailable: 150 });
    providerAuth = await signIn(provider);
    receiverAuth = await signIn(receiver);
  });

  describe('POST /bookings', () => {
    it('201: BookingDetails with the points held', async () => {
      const service = await makeService();

      const res = await http().post('/api/v1/bookings').set(receiverAuth).send({ serviceId: service.id, note: NOTE }).expect(201);

      expect(res.body).toMatchObject({ status: 'PENDING', myRole: 'RECEIVER', pricePoints: 100, allowedActions: ['CANCEL'] });
      expect(typeof res.body.expiresAt).toBe('string');
    });

    it('422 INSUFFICIENT_POINTS with details pointsNeeded', async () => {
      const service = await makeService('SESSION', 260);

      const res = await http().post('/api/v1/bookings').set(receiverAuth).send({ serviceId: service.id, note: NOTE }).expect(422);

      expect(res.body.error).toMatchObject({
        code: 'INSUFFICIENT_POINTS',
        details: [{ field: 'pointsNeeded', value: 110, message: 'You need 110 more points' }],
      });
    });

    it('409 DUPLICATE_OPEN_BOOKING, 422 CANNOT_BOOK_OWN_SERVICE, 400 for a short note', async () => {
      const service = await makeService();
      await http().post('/api/v1/bookings').set(receiverAuth).send({ serviceId: service.id, note: NOTE }).expect(201);

      expect((await http().post('/api/v1/bookings').set(receiverAuth).send({ serviceId: service.id, note: NOTE }).expect(409)).body.error.code).toBe('DUPLICATE_OPEN_BOOKING');
      expect((await http().post('/api/v1/bookings').set(providerAuth).send({ serviceId: service.id, note: NOTE }).expect(422)).body.error.code).toBe('CANNOT_BOOK_OWN_SERVICE');
      expect((await http().post('/api/v1/bookings').set(receiverAuth).send({ serviceId: service.id, note: 'short' }).expect(400)).body.error.details).toEqual([
        expect.objectContaining({ field: 'note' }),
      ]);
    });

    it('403 EMAIL_NOT_VERIFIED for an unverified member', async () => {
      const unverified = await insertUser(dataSource, { emailVerifiedAt: null });
      const service = await makeService();

      const res = await http().post('/api/v1/bookings').set(await signIn(unverified)).send({ serviceId: service.id, note: NOTE }).expect(403);
      expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    });
  });

  describe('GET /bookings', () => {
    it('200: my bookings filtered by role', async () => {
      const id = await createBooking();

      const asProvider = await http().get('/api/v1/bookings').query({ role: 'provider' }).set(providerAuth).expect(200);
      expect(asProvider.body).toMatchObject({ data: [{ id, myRole: 'PROVIDER' }], meta: { total: 1 } });
      expect((await http().get('/api/v1/bookings').query({ role: 'provider' }).set(receiverAuth).expect(200)).body.meta.total).toBe(0);
    });

    it('400 VALIDATION_ERROR for an unknown role, 401 without a token', async () => {
      await http().get('/api/v1/bookings').query({ role: 'admin' }).set(receiverAuth).expect(400);
      expect((await http().get('/api/v1/bookings').expect(401)).body.error.code).toBe('UNAUTHENTICATED');
    });
  });

  describe('GET /bookings/{id}', () => {
    it('200 for a side, 403 FORBIDDEN for anyone else, 404 for an unknown id', async () => {
      const id = await createBooking();
      const stranger = await signIn(await insertUser(dataSource));

      expect((await http().get(`/api/v1/bookings/${id}`).set(providerAuth).expect(200)).body).toMatchObject({
        myRole: 'PROVIDER',
        allowedActions: ['ACCEPT', 'DECLINE'],
        events: [{ action: 'CREATED' }],
      });
      expect((await http().get(`/api/v1/bookings/${id}`).set(stranger).expect(403)).body.error.code).toBe('FORBIDDEN');
      expect((await http().get(`/api/v1/bookings/${MISSING}`).set(providerAuth).expect(404)).body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('POST /bookings/{id}/accept', () => {
    it('200: accepted, the phones are shared', async () => {
      const id = await createBooking();

      const res = await post(`${id}/accept`, providerAuth).expect(200);
      expect(res.body).toMatchObject({ status: 'ACCEPTED', otherParty: { phone: receiver.phone } });
    });

    it('409 INVALID_STATE_TRANSITION when the receiver tries', async () => {
      const id = await createBooking();
      expect((await post(`${id}/accept`, receiverAuth).expect(409)).body.error.code).toBe('INVALID_STATE_TRANSITION');
    });
  });

  describe('POST /bookings/{id}/decline', () => {
    it('200 with or without a body; 409 the second time', async () => {
      const id = await createBooking();

      expect((await post(`${id}/decline`, providerAuth).expect(200)).body).toMatchObject({ status: 'DECLINED', declineReason: null });
      expect((await post(`${id}/decline`, providerAuth, { reason: 'Busy' }).expect(409)).body.error.code).toBe('INVALID_STATE_TRANSITION');
    });

    it('400 for a reason over 300 characters', async () => {
      const id = await createBooking();
      await post(`${id}/decline`, providerAuth, { reason: 'x'.repeat(301) }).expect(400);
    });
  });

  describe('POST /bookings/{id}/cancel', () => {
    it('200: the receiver cancels a pending booking and gets the points back', async () => {
      const id = await createBooking();

      expect((await post(`${id}/cancel`, receiverAuth, { reason: 'Changed my mind' }).expect(200)).body).toMatchObject({
        status: 'CANCELLED',
        cancelledBy: 'RECEIVER',
      });
      expect((await http().get('/api/v1/wallet').set(receiverAuth).expect(200)).body).toEqual({ pointsAvailable: 150, pointsHeld: 0 });
    });

    it('409 when the agreed date has passed (use a dispute instead)', async () => {
      const id = await createBooking();
      await post(`${id}/accept`, providerAuth).expect(200);
      await dataSource.getRepository(Booking).update({ id }, { scheduledAt: new Date(Date.now() - HOUR) });

      expect((await post(`${id}/cancel`, receiverAuth, {}).expect(409)).body.error.code).toBe('INVALID_STATE_TRANSITION');
    });
  });

  describe('PATCH /bookings/{id}/schedule', () => {
    it('200: sets the agreed date', async () => {
      const id = await createBooking();
      await post(`${id}/accept`, providerAuth).expect(200);
      const when = new Date(Date.now() + 48 * HOUR).toISOString();

      const res = await http().patch(`/api/v1/bookings/${id}/schedule`).set(providerAuth).send({ scheduledAt: when }).expect(200);
      expect(res.body).toMatchObject({ scheduledAt: when, allowedActions: ['CANCEL', 'SET_SCHEDULE'] });
    });

    it('400 for a date in the past', async () => {
      const id = await createBooking();
      await post(`${id}/accept`, providerAuth).expect(200);

      const res = await http().patch(`/api/v1/bookings/${id}/schedule`).set(providerAuth).send({ scheduledAt: '2020-01-01T10:00:00Z' }).expect(400);
      expect(res.body.error.details).toEqual([expect.objectContaining({ field: 'scheduledAt' })]);
    });
  });

  describe('POST /bookings/{id}/deliver', () => {
    it('200 with no body at all (v1.3)', async () => {
      const id = await createBooking('DELIVERABLE');
      await post(`${id}/accept`, providerAuth).expect(200);

      const res = await post(`${id}/deliver`, providerAuth).expect(200);
      expect(res.body).toMatchObject({ status: 'DELIVERED', deliveryNote: null, deliveryLinks: [] });
      expect(typeof res.body.autoCompleteAt).toBe('string');
    });

    it('400 for an http:// link, 409 on a pending booking', async () => {
      const id = await createBooking('DELIVERABLE');
      await post(`${id}/deliver`, providerAuth, {}).expect(409);
      await post(`${id}/accept`, providerAuth).expect(200);
      await post(`${id}/deliver`, providerAuth, { links: ['http://example.com'] }).expect(400);
    });
  });

  describe('POST /bookings/{id}/request-changes', () => {
    it('200: back to ACCEPTED; 422 LIMIT_REACHED after the second time', async () => {
      const id = await createBooking('DELIVERABLE');
      await post(`${id}/accept`, providerAuth).expect(200);
      for (let round = 1; round <= 2; round += 1) {
        await post(`${id}/deliver`, providerAuth).expect(200);
        const res = await post(`${id}/request-changes`, receiverAuth, { note: 'Please make the blue darker.' }).expect(200);
        expect(res.body).toMatchObject({ status: 'ACCEPTED', changeRequestsCount: round });
      }
      await post(`${id}/deliver`, providerAuth).expect(200);

      const res = await post(`${id}/request-changes`, receiverAuth, { note: 'And one more change.' }).expect(422);
      expect(res.body.error.code).toBe('LIMIT_REACHED');
    });
  });

  describe('POST /bookings/{id}/confirm', () => {
    it('200: completed, the provider is paid', async () => {
      const id = await createBooking();
      await post(`${id}/accept`, providerAuth).expect(200);
      await post(`${id}/deliver`, providerAuth).expect(200);

      expect((await post(`${id}/confirm`, receiverAuth).expect(200)).body).toMatchObject({ status: 'COMPLETED' });
      expect((await http().get('/api/v1/wallet').set(providerAuth).expect(200)).body).toEqual({ pointsAvailable: 100, pointsHeld: 0 });
    });

    it('409 before delivery', async () => {
      const id = await createBooking();
      expect((await post(`${id}/confirm`, receiverAuth).expect(409)).body.error.code).toBe('INVALID_STATE_TRANSITION');
    });
  });

  describe('GET /wallet and GET /wallet/transactions', () => {
    it('200: balance and history, newest first, with a type filter', async () => {
      await createBooking();

      expect((await http().get('/api/v1/wallet').set(receiverAuth).expect(200)).body).toEqual({ pointsAvailable: 50, pointsHeld: 100 });
      const res = await http().get('/api/v1/wallet/transactions').query({ type: 'BOOKING_HOLD' }).set(receiverAuth).expect(200);
      expect(res.body).toMatchObject({
        data: [{ type: 'BOOKING_HOLD', availableChange: -100, heldChange: 100, availableAfter: 50, heldAfter: 100 }],
        meta: { page: 1, pageSize: 20, total: 1 },
      });
    });

    it('401 without a token, 400 for an unknown type', async () => {
      expect((await http().get('/api/v1/wallet').expect(401)).body.error.code).toBe('UNAUTHENTICATED');
      await http().get('/api/v1/wallet/transactions').query({ type: 'GIFT' }).set(receiverAuth).expect(400);
    });
  });
});
