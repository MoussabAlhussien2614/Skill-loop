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
import { insertUser, reloadUser, resetDatabase } from './helpers/test-db.js';

const LANGUAGES = '5e0c7a10-0000-4000-8000-000000000001';
const MISSING = '00000000-0000-4000-8000-000000000000';
const REASON = 'The portfolio link does not show your own work.';
const LINKS = [{ name: 'GitHub', url: 'https://github.com/samer' }];

type Auth = { Authorization: string };

describe('Verified badge routes (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let member: User;
  let memberAuth: Auth;
  let adminAuth: Auth;
  const http = () => request(app.getHttpServer());

  const signIn = async (user: User): Promise<Auth> => {
    const { accessToken } = await app
      .get(AuthTokensService)
      .issueAccess(user.id);
    return { Authorization: `Bearer ${accessToken}` };
  };

  const sendRequest = (auth: Auth = memberAuth, body: object = {}) =>
    http()
      .post('/api/v1/me/verification')
      .set(auth)
      .send({ links: LINKS, note: 'My public work.', ...body });

  /** A PENDING request of the member, through the route. */
  const pendingRequest = async () =>
    (await sendRequest().expect(201)).body.id as string;

  const approve = (id: string, auth: Auth = adminAuth) =>
    http().post(`/api/v1/admin/verification-requests/${id}/approve`).set(auth);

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
    member = await insertUser(dataSource, { fullName: 'Samer' });
    memberAuth = await signIn(member);
    adminAuth = await signIn(
      await insertUser(dataSource, { fullName: 'Boss', role: 'ADMIN' }),
    );
  });

  // --- member ------------------------------------------------------------------

  describe('GET /me/verification', () => {
    it('200: no badge and no request yet; then the pending request; 401 without login', async () => {
      const empty = await http()
        .get('/api/v1/me/verification')
        .set(memberAuth)
        .expect(200);
      expect(empty.body).toEqual({
        hasVerifiedBadge: false,
        latestRequest: null,
        canRequestAt: null,
      });

      const id = await pendingRequest();
      const after = await http()
        .get('/api/v1/me/verification')
        .set(memberAuth)
        .expect(200);
      expect(after.body.latestRequest).toMatchObject({
        id,
        status: 'PENDING',
      });

      await http().get('/api/v1/me/verification').expect(401);
    });
  });

  describe('POST /me/verification', () => {
    it('201: a PENDING request with the links', async () => {
      const res = await sendRequest().expect(201);
      expect(res.body).toMatchObject({
        status: 'PENDING',
        links: LINKS,
        note: 'My public work.',
      });
    });

    it('403 EMAIL_NOT_VERIFIED / PHONE_REQUIRED, 409 with a pending request, 400 for a non-https link', async () => {
      const unverified = await insertUser(dataSource, {
        emailVerifiedAt: null,
      });
      expect(
        (await sendRequest(await signIn(unverified)).expect(403)).body.error
          .code,
      ).toBe('EMAIL_NOT_VERIFIED');
      const noPhone = await insertUser(dataSource, { phone: null });
      expect(
        (await sendRequest(await signIn(noPhone)).expect(403)).body.error.code,
      ).toBe('PHONE_REQUIRED');

      await pendingRequest();
      expect((await sendRequest().expect(409)).body.error.code).toBe(
        'ALREADY_EXISTS',
      );

      const other = await signIn(await insertUser(dataSource));
      const bad = await sendRequest(other, {
        links: [{ name: 'Site', url: 'http://plain.example.com' }],
      }).expect(400);
      expect(bad.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('429 RATE_LIMITED on the 6th request in an hour, per member', async () => {
      const codes: number[] = [];
      for (let i = 0; i < 6; i += 1) codes.push((await sendRequest()).status);

      // 1 created, then "already pending" (still counted by the limiter), then limited.
      expect(codes).toEqual([201, 409, 409, 409, 409, 429]);
      const limited = await sendRequest().expect(429);
      expect(limited.body.error.code).toBe('RATE_LIMITED');

      const other = await signIn(await insertUser(dataSource));
      await sendRequest(other).expect(201);
    });
  });

  // --- admin queue -------------------------------------------------------------

  describe('GET /admin/verification-requests and /{id}', () => {
    it('200: PENDING by default, oldest first; one request with the member', async () => {
      const first = await pendingRequest();
      const otherMember = await insertUser(dataSource, { fullName: 'Lina' });
      const second = (await sendRequest(await signIn(otherMember)).expect(201))
        .body.id as string;

      const list = await http()
        .get('/api/v1/admin/verification-requests')
        .set(adminAuth)
        .expect(200);
      expect(list.body.meta.total).toBe(2);
      expect(list.body.data.map((r: { id: string }) => r.id)).toEqual([
        first,
        second,
      ]);

      const one = await http()
        .get(`/api/v1/admin/verification-requests/${first}`)
        .set(adminAuth)
        .expect(200);
      expect(one.body).toMatchObject({
        id: first,
        status: 'PENDING',
        user: { id: member.id },
      });
    });

    it('404 for a missing or malformed id, 403 for a member', async () => {
      await http()
        .get(`/api/v1/admin/verification-requests/${MISSING}`)
        .set(adminAuth)
        .expect(404);
      await http()
        .get('/api/v1/admin/verification-requests/nope')
        .set(adminAuth)
        .expect(404);
      const forbidden = await http()
        .get('/api/v1/admin/verification-requests')
        .set(memberAuth)
        .expect(403);
      expect(forbidden.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('POST /admin/verification-requests/{id}/approve and /reject', () => {
    it('approve 200: badge set and the 100 points once; approving again is 409', async () => {
      const id = await pendingRequest();

      const res = await approve(id).expect(200);
      expect(res.body).toMatchObject({ id, status: 'APPROVED' });
      const fresh = await reloadUser(dataSource, member.id);
      expect(fresh.verifiedBadgeAt).not.toBeNull();
      expect(fresh.pointsAvailable).toBe(100);

      const again = await approve(id).expect(409);
      expect(again.body.error.code).toBe('INVALID_STATE_TRANSITION');
      expect((await reloadUser(dataSource, member.id)).pointsAvailable).toBe(
        100,
      );
    });

    it('reject 200 with the reason; 400 for a short reason; 404 for a missing request; 403 for a member', async () => {
      const id = await pendingRequest();

      await http()
        .post(`/api/v1/admin/verification-requests/${id}/reject`)
        .set(adminAuth)
        .send({ reason: 'too short' })
        .expect(400);
      const res = await http()
        .post(`/api/v1/admin/verification-requests/${id}/reject`)
        .set(adminAuth)
        .send({ reason: REASON })
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'REJECTED',
        reviewReason: REASON,
      });

      await approve(MISSING).expect(404);
      await approve(id, memberAuth).expect(403);
    });
  });

  // --- remove badge --------------------------------------------------------------

  describe('POST /admin/users/{id}/remove-badge', () => {
    it('200 AdminUserDetails: badge gone, counters and the recent transactions', async () => {
      await approve(await pendingRequest()).expect(200);
      const repo = dataSource.getRepository(Service);
      await repo.save(
        repo.create({
          providerId: member.id,
          categoryId: LANGUAGES,
          title: 'IELTS speaking practice',
          description: 'A service used by the badge route tests.',
          type: 'SESSION',
          durationMinutes: 60,
          level: 'INTERMEDIATE',
          mode: 'ONLINE',
          pricePoints: 100,
          suggestedPoints: 100,
        }),
      );

      const res = await http()
        .post(`/api/v1/admin/users/${member.id}/remove-badge`)
        .set(adminAuth)
        .send({ reason: REASON })
        .expect(200);

      expect(res.body).toMatchObject({
        id: member.id,
        fullName: 'Samer',
        email: member.email,
        role: 'USER',
        status: 'ACTIVE',
        emailVerified: true,
        hasVerifiedBadge: false,
        pointsAvailable: 100, // the bonus is not taken back (VER-07)
        activeServicesCount: 1,
        bookingsAsReceiverCount: 0,
        bookingsAsProviderCount: 0,
        completedBookingsCount: 0,
      });
      expect(res.body.recentTransactions).toMatchObject([
        { type: 'VERIFIED_BADGE_BONUS', availableChange: 100 },
      ]);
      const mine = await http()
        .get('/api/v1/me/verification')
        .set(memberAuth)
        .expect(200);
      expect(mine.body.latestRequest.status).toBe('REVOKED');
    });

    it('409 without a badge, 404 for an unknown member, 400 without a reason, 403 for a member', async () => {
      const noBadge = await http()
        .post(`/api/v1/admin/users/${member.id}/remove-badge`)
        .set(adminAuth)
        .send({ reason: REASON })
        .expect(409);
      expect(noBadge.body.error.code).toBe('INVALID_STATE_TRANSITION');
      await http()
        .post(`/api/v1/admin/users/${MISSING}/remove-badge`)
        .set(adminAuth)
        .send({ reason: REASON })
        .expect(404);
      await http()
        .post('/api/v1/admin/users/nope/remove-badge')
        .set(adminAuth)
        .send({ reason: REASON })
        .expect(404);
      await http()
        .post(`/api/v1/admin/users/${member.id}/remove-badge`)
        .set(adminAuth)
        .send({})
        .expect(400);
      await http()
        .post(`/api/v1/admin/users/${member.id}/remove-badge`)
        .set(memberAuth)
        .send({ reason: REASON })
        .expect(403);
    });
  });
});
