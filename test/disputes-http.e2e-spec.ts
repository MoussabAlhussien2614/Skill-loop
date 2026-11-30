import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
import { LocalStorageService } from '../src/storage/local-storage.service.js';
import type { User } from '../src/users/user.entity.js';
import { PNG, SVG } from './helpers/images.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';
import { insertUser, resetDatabase } from './helpers/test-db.js';

const LANGUAGES = '5e0c7a10-0000-4000-8000-000000000001';
const MISSING = '00000000-0000-4000-8000-000000000000';
const NOTE = 'Free on weekday evenings, want IELTS speaking practice.';
const DESCRIPTION = 'The provider did not join the call at the agreed time.';

type Auth = { Authorization: string };

describe('Disputes routes (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let root: string;
  let provider: User;
  let receiver: User;
  let providerAuth: Auth;
  let receiverAuth: Auth;
  let adminAuth: Auth;
  const http = () => request(app.getHttpServer());

  const signIn = async (user: User): Promise<Auth> => {
    const { accessToken } = await app
      .get(AuthTokensService)
      .issueAccess(user.id);
    return { Authorization: `Bearer ${accessToken}` };
  };

  /** A DELIVERED booking through the real routes. */
  const deliveredBooking = async () => {
    const repo = dataSource.getRepository(Service);
    const service = await repo.save(
      repo.create({
        providerId: provider.id,
        categoryId: LANGUAGES,
        title: 'IELTS speaking practice',
        description: 'A service used by the disputes route tests.',
        type: 'SESSION',
        durationMinutes: 60,
        level: 'INTERMEDIATE',
        mode: 'ONLINE',
        pricePoints: 100,
        suggestedPoints: 100,
      }),
    );
    const id = (
      await http()
        .post('/api/v1/bookings')
        .set(receiverAuth)
        .send({ serviceId: service.id, note: NOTE })
        .expect(201)
    ).body.id as string;
    await http()
      .post(`/api/v1/bookings/${id}/accept`)
      .set(providerAuth)
      .expect(200);
    await http()
      .post(`/api/v1/bookings/${id}/deliver`)
      .set(providerAuth)
      .expect(200);
    return id;
  };

  const openDispute = (bookingId: string, auth: Auth = receiverAuth) =>
    http()
      .post(`/api/v1/bookings/${bookingId}/dispute`)
      .set(auth)
      .field('reason', 'PROVIDER_NO_SHOW')
      .field('description', DESCRIPTION);

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'skill-loop-disputes-http-'));
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailTransport)
      .useValue(new MemoryMailTransport())
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .overrideProvider(LocalStorageService)
      .useValue(
        new LocalStorageService({
          root,
          signingKey: 'h'.repeat(32),
          apiUrl: 'http://api.test',
        }),
      )
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await resetDatabase(dataSource);
    provider = await insertUser(dataSource, { fullName: 'Reem' });
    receiver = await insertUser(dataSource, {
      fullName: 'Samer',
      pointsAvailable: 150,
    });
    providerAuth = await signIn(provider);
    receiverAuth = await signIn(receiver);
    adminAuth = await signIn(
      await insertUser(dataSource, { fullName: 'Boss', role: 'ADMIN' }),
    );
  });

  describe('POST /bookings/{id}/dispute', () => {
    it('201 multipart with images: the dispute, and the booking now points to it', async () => {
      const bookingId = await deliveredBooking();

      const res = await openDispute(bookingId)
        .attach('images', PNG, {
          filename: 'one.png',
          contentType: 'image/png',
        })
        .attach('images', PNG, {
          filename: 'two.png',
          contentType: 'image/png',
        })
        .expect(201);

      expect(res.body).toMatchObject({
        bookingId,
        status: 'OPEN',
        reason: 'PROVIDER_NO_SHOW',
        description: DESCRIPTION,
      });
      expect(res.body.receiverImages).toHaveLength(2);
      expect(
        (
          await http()
            .get(`/api/v1/bookings/${bookingId}`)
            .set(receiverAuth)
            .expect(200)
        ).body,
      ).toMatchObject({
        status: 'DISPUTED',
        disputeId: res.body.id,
      });
    });

    it('409 DISPUTE_EXISTS, 403 for the provider, 400 for a short description', async () => {
      const bookingId = await deliveredBooking();
      await openDispute(bookingId).expect(201);

      expect((await openDispute(bookingId).expect(409)).body.error.code).toBe(
        'DISPUTE_EXISTS',
      );
      expect(
        (await openDispute(bookingId, providerAuth).expect(403)).body.error
          .code,
      ).toBe('FORBIDDEN');
      const short = await http()
        .post(`/api/v1/bookings/${bookingId}/dispute`)
        .set(receiverAuth)
        .field('reason', 'OTHER')
        .field('description', 'too short')
        .expect(400);
      expect(short.body.error.details).toEqual([
        expect.objectContaining({ field: 'description' }),
      ]);
    });

    it('400 on images: not an image, over 5 MB, more than 5 files (VALIDATION_ERROR on images)', async () => {
      const bookingId = await deliveredBooking();
      const fieldOf = (res: request.Response) =>
        res.body.error.details?.[0]?.field as string;

      const svg = await openDispute(bookingId)
        .attach('images', SVG, {
          filename: 'cat.png',
          contentType: 'image/png',
        })
        .expect(400);
      expect(fieldOf(svg)).toBe('images');

      const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
      const tooBig = await openDispute(bookingId)
        .attach('images', big, {
          filename: 'big.png',
          contentType: 'image/png',
        })
        .expect(400);
      expect(tooBig.body.error).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [
          { field: 'images', message: 'Each image must be at most 5 MB' },
        ],
      });

      let six = openDispute(bookingId);
      for (let i = 0; i < 6; i += 1)
        six = six.attach('images', PNG, {
          filename: `${i}.png`,
          contentType: 'image/png',
        });
      const tooMany = await six.expect(400);
      expect(tooMany.body.error.details).toEqual([
        { field: 'images', message: 'At most 5 images' },
      ]);
    });
  });

  describe('GET /disputes/{id} and POST /disputes/{id}/response', () => {
    it('either side reads it (no contacts); the provider responds once; 409 the second time', async () => {
      const bookingId = await deliveredBooking();
      const { id } = (await openDispute(bookingId).expect(201)).body as {
        id: string;
      };

      const asProvider = await http()
        .get(`/api/v1/disputes/${id}`)
        .set(providerAuth)
        .expect(200);
      expect(asProvider.body).not.toHaveProperty('receiver');

      const answered = await http()
        .post(`/api/v1/disputes/${id}/response`)
        .set(providerAuth)
        .field('response', 'I waited 20 minutes.')
        .attach('images', PNG, {
          filename: 'call.png',
          contentType: 'image/png',
        })
        .expect(200);
      expect(answered.body).toMatchObject({
        providerResponse: 'I waited 20 minutes.',
      });
      expect(answered.body.providerImages).toHaveLength(1);

      const again = await http()
        .post(`/api/v1/disputes/${id}/response`)
        .set(providerAuth)
        .field('response', 'Again')
        .expect(409);
      expect(again.body.error.code).toBe('ALREADY_EXISTS');
    });

    it('403 for a stranger, 404 for an unknown id, 403 when the receiver tries to respond', async () => {
      const bookingId = await deliveredBooking();
      const { id } = (await openDispute(bookingId).expect(201)).body as {
        id: string;
      };
      const stranger = await signIn(await insertUser(dataSource));

      await http().get(`/api/v1/disputes/${id}`).set(stranger).expect(403);
      await http()
        .get(`/api/v1/disputes/${MISSING}`)
        .set(receiverAuth)
        .expect(404);
      await http()
        .post(`/api/v1/disputes/${id}/response`)
        .set(receiverAuth)
        .field('response', 'Me too')
        .expect(403);
    });

    it('the signed image link downloads the file without login', async () => {
      const bookingId = await deliveredBooking();
      const res = await openDispute(bookingId)
        .attach('images', PNG, {
          filename: 'one.png',
          contentType: 'image/png',
        })
        .expect(201);
      const link = new URL(res.body.receiverImages[0] as string);

      const file = await http()
        .get(`${link.pathname}${link.search}`)
        .expect(200);
      expect(file.headers['content-type']).toBe('image/png');
    });
  });

  describe('admin routes', () => {
    it('GET /admin/disputes and /admin/disputes/{id}: the admin view with phones; 403 for members', async () => {
      const bookingId = await deliveredBooking();
      const { id } = (await openDispute(bookingId).expect(201)).body as {
        id: string;
      };

      const list = await http()
        .get('/api/v1/admin/disputes')
        .set(adminAuth)
        .expect(200);
      expect(list.body).toMatchObject({
        data: [
          {
            id,
            receiver: { phone: receiver.phone },
            provider: { phone: provider.phone },
          },
        ],
        meta: { total: 1 },
      });
      expect(
        (
          await http()
            .get(`/api/v1/admin/disputes/${id}`)
            .set(adminAuth)
            .expect(200)
        ).body.booking,
      ).toMatchObject({ id: bookingId });

      expect(
        (
          await http()
            .get('/api/v1/admin/disputes')
            .set(receiverAuth)
            .expect(403)
        ).body.error.code,
      ).toBe('FORBIDDEN');
      await http()
        .get(`/api/v1/admin/disputes/${id}`)
        .set(providerAuth)
        .expect(403);
      await http()
        .get(`/api/v1/admin/disputes/${MISSING}`)
        .set(adminAuth)
        .expect(404);
    });

    it('POST /admin/disputes/{id}/resolve: 200 split, 400 mismatched percent, 409 the second time, 403 for members', async () => {
      const bookingId = await deliveredBooking();
      const { id } = (await openDispute(bookingId).expect(201)).body as {
        id: string;
      };
      await http()
        .post(`/api/v1/disputes/${id}/response`)
        .set(providerAuth)
        .field('response', 'I was there.')
        .expect(200);
      const body = {
        decision: 'SPLIT',
        receiverPercent: 50,
        adminNote: 'Half the session happened.',
      };

      await http()
        .post(`/api/v1/admin/disputes/${id}/resolve`)
        .set(receiverAuth)
        .send(body)
        .expect(403);
      const mismatch = await http()
        .post(`/api/v1/admin/disputes/${id}/resolve`)
        .set(adminAuth)
        .send({ ...body, decision: 'REFUND_RECEIVER' })
        .expect(400);
      expect(mismatch.body.error.details).toEqual([
        expect.objectContaining({ field: 'receiverPercent' }),
      ]);

      expect(
        (
          await http()
            .post(`/api/v1/admin/disputes/${id}/resolve`)
            .set(adminAuth)
            .send(body)
            .expect(200)
        ).body,
      ).toMatchObject({
        status: 'RESOLVED',
        booking: { status: 'RESOLVED' },
      });
      expect(
        (await http().get('/api/v1/wallet').set(receiverAuth).expect(200)).body,
      ).toEqual({ pointsAvailable: 100, pointsHeld: 0 });
      expect(
        (
          await http()
            .post(`/api/v1/admin/disputes/${id}/resolve`)
            .set(adminAuth)
            .send(body)
            .expect(409)
        ).body.error.code,
      ).toBe('INVALID_STATE_TRANSITION');
    });
  });
});
