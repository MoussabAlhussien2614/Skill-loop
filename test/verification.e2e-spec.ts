import { Test, type TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppException } from '../src/common/app.exception.js';
import { MailTransport } from '../src/mail/mail.transport.js';
import { notificationRecipients } from './helpers/notifications.js';
import type { User } from '../src/users/user.entity.js';
import { VerificationRequest } from '../src/verification/verification-request.entity.js';
import { VerificationModule } from '../src/verification/verification.module.js';
import { VerificationService } from '../src/verification/verification.service.js';
import { WalletTransaction } from '../src/wallet/wallet-transaction.entity.js';
import { adminActions } from './helpers/admin.js';
import {
  insertUser,
  reloadUser,
  resetDatabase,
  testDatabaseModule,
} from './helpers/test-db.js';
import {
  mailConfigModule,
  MemoryMailTransport,
} from './helpers/memory-mail.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const LINKS = [
  { name: 'LinkedIn', url: 'https://www.linkedin.com/in/reem-khalil' },
];
const REASON = 'The links do not show your own work.';

/** Runs `fn` and returns the AppException it throws (fails the test if it doesn't). */
async function appError(
  fn: () => Promise<unknown>,
): Promise<{ status: number; body: unknown }> {
  const error = await fn().then(
    () => {
      throw new Error('expected an AppException');
    },
    (e: unknown) => e,
  );
  if (!(error instanceof AppException)) throw error;
  return { status: error.getStatus(), body: error.getResponse() };
}

describe('Verified badge (real database)', () => {
  let moduleRef: TestingModule;
  let dataSource: DataSource;
  let badges: VerificationService;
  let admin: User;
  const mail = new MemoryMailTransport();

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [mailConfigModule(), testDatabaseModule(), VerificationModule],
    })
      .overrideProvider(MailTransport)
      .useValue(mail)
      .compile();
    dataSource = moduleRef.get(DataSource);
    badges = moduleRef.get(VerificationService);
  });

  afterAll(() => moduleRef.close());

  beforeEach(async () => {
    await resetDatabase(dataSource);
    mail.clear();
    admin = await insertUser(dataSource, { role: 'ADMIN', fullName: 'Admin' });
  });

  /** Moves the latest decision of this member `days` into the past. */
  const ageDecision = (userId: string, days: number) =>
    dataSource.query(
      `UPDATE "verification_requests"
          SET "reviewed_at" = "reviewed_at" - make_interval(days => $2),
              "revoked_at" = "revoked_at" - make_interval(days => $2)
        WHERE "user_id" = $1`,
      [userId, days],
    );

  const badgeBonusRows = (userId: string) =>
    dataSource
      .getRepository(WalletTransaction)
      .countBy({ userId, type: 'VERIFIED_BADGE_BONUS' });

  describe('member request (VER-01, VER-02)', () => {
    it('creates a PENDING request and shows it as the latest', async () => {
      const member = await insertUser(dataSource);

      const created = await badges.request(member.id, {
        links: LINKS,
        note: 'IELTS teacher',
      });

      expect(created).toMatchObject({
        status: 'PENDING',
        links: LINKS,
        note: 'IELTS teacher',
        reviewReason: null,
      });
      expect(
        await badges.getMine(await reloadUser(dataSource, member.id)),
      ).toEqual({
        hasVerifiedBadge: false,
        latestRequest: expect.objectContaining({
          id: created.id,
          status: 'PENDING',
        }),
        canRequestAt: null,
      });
    });

    it('allows only one pending request: 409 ALREADY_EXISTS', async () => {
      const member = await insertUser(dataSource);
      await badges.request(member.id, { links: LINKS });

      expect(
        await appError(() => badges.request(member.id, { links: LINKS })),
      ).toMatchObject({
        status: 409,
        body: { code: 'ALREADY_EXISTS' },
      });
    });

    it('creates exactly one request when two are sent at the same time', async () => {
      const member = await insertUser(dataSource);

      const results = await Promise.allSettled([
        badges.request(member.id, { links: LINKS }),
        badges.request(member.id, { links: LINKS }),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(
        await dataSource
          .getRepository(VerificationRequest)
          .countBy({ userId: member.id }),
      ).toBe(1);
    });

    it('needs a verified member: 403 EMAIL_NOT_VERIFIED / PHONE_REQUIRED', async () => {
      const unverified = await insertUser(dataSource, {
        emailVerifiedAt: null,
      });
      const noPhone = await insertUser(dataSource, { phone: null });

      expect(
        await appError(() => badges.request(unverified.id, { links: LINKS })),
      ).toMatchObject({
        status: 403,
        body: { code: 'EMAIL_NOT_VERIFIED' },
      });
      expect(
        await appError(() => badges.request(noPhone.id, { links: LINKS })),
      ).toMatchObject({
        status: 403,
        body: { code: 'PHONE_REQUIRED' },
      });
    });

    it('accepts at most badge.max_links (5) links', async () => {
      const member = await insertUser(dataSource);
      const six = Array.from({ length: 6 }, (_, i) => ({
        name: `Link ${i}`,
        url: `https://example.com/${i}`,
      }));

      expect(
        await appError(() => badges.request(member.id, { links: six })),
      ).toMatchObject({
        status: 400,
        body: { code: 'VALIDATION_ERROR', details: [{ field: 'links' }] },
      });
    });
  });

  describe('reject and the 7-day wait (VER-03, VER-06, VER-R3)', () => {
    it('rejects with a reason, then blocks a new request for 7 days with canRequestAt', async () => {
      const member = await insertUser(dataSource);
      const request = await badges.request(member.id, { links: LINKS });

      const rejected = await badges.reject(request.id, admin.id, REASON);

      expect(rejected).toMatchObject({
        status: 'REJECTED',
        reviewReason: REASON,
        reviewedBy: { id: admin.id },
      });
      expect(await adminActions(dataSource)).toEqual([
        {
          admin_id: admin.id,
          action: 'BADGE_REJECTED',
          target_type: 'verification_request',
          target_id: request.id,
          details: { userId: member.id, reason: REASON },
        },
      ]);
      const reviewedAt = rejected.reviewedAt!;
      const expected = new Date(
        reviewedAt.getTime() + 7 * DAY_MS,
      ).toISOString();

      expect(
        await appError(() => badges.request(member.id, { links: LINKS })),
      ).toEqual({
        status: 422,
        body: {
          code: 'BADGE_REAPPLY_TOO_SOON',
          message: 'You can send a new verification request later',
          details: [
            {
              field: 'canRequestAt',
              message: `You can request again on ${expected.slice(0, 10)}`,
              value: expected,
            },
          ],
        },
      });
      const mine = await badges.getMine(
        await reloadUser(dataSource, member.id),
      );
      expect(mine.canRequestAt?.toISOString()).toBe(expected);
      const [rejectedMail] = mail.to(member.email);
      expect(rejectedMail.subject).toBe(
        'Your verified badge request was not approved',
      );
      expect(rejectedMail.text).toContain(`Reason: ${REASON}`);
      expect(await notificationRecipients(dataSource, 'BADGE_REJECTED', { canRequestAt: expected })).toEqual([member.email]);
      expect(rejectedMail.text).toContain(
        `You can send a new request on ${expected.slice(0, 10)}.`,
      );
    });

    it('allows a new request once the 7 days have passed', async () => {
      const member = await insertUser(dataSource);
      const request = await badges.request(member.id, { links: LINKS });
      await badges.reject(request.id, admin.id, REASON);
      await ageDecision(member.id, 8);

      expect(
        (await badges.getMine(await reloadUser(dataSource, member.id)))
          .canRequestAt,
      ).toBeNull();
      expect(await badges.request(member.id, { links: LINKS })).toMatchObject({
        status: 'PENDING',
      });
    });

    it('decides a request only once: 409 INVALID_STATE_TRANSITION, unknown id 404', async () => {
      const member = await insertUser(dataSource);
      const request = await badges.request(member.id, { links: LINKS });
      await badges.reject(request.id, admin.id, REASON);

      expect(
        await appError(() => badges.approve(request.id, admin.id)),
      ).toMatchObject({
        status: 409,
        body: { code: 'INVALID_STATE_TRANSITION' },
      });
      expect(
        await appError(() =>
          badges.approve('00000000-0000-4000-8000-000000000000', admin.id),
        ),
      ).toMatchObject({ status: 404, body: { code: 'NOT_FOUND' } });
    });
  });

  describe('approve, bonus once, remove (VER-04, VER-05, VER-07)', () => {
    it('approves: badge on, 100 bonus points in the same transaction, email', async () => {
      const member = await insertUser(dataSource);
      const request = await badges.request(member.id, { links: LINKS });

      const approved = await badges.approve(request.id, admin.id);

      expect(approved).toMatchObject({
        status: 'APPROVED',
        user: { id: member.id, hasVerifiedBadge: true },
      });
      const after = await reloadUser(dataSource, member.id);
      expect(after.verifiedBadgeAt).toBeInstanceOf(Date);
      expect(after.pointsAvailable).toBe(100);
      expect(await badgeBonusRows(member.id)).toBe(1);
      const [approvedMail] = mail.to(member.email);
      expect(await notificationRecipients(dataSource, 'BADGE_APPROVED', { bonusPoints: 100 })).toEqual([member.email]);
      expect(approvedMail.subject).toBe('You have the verified badge');
      expect(approvedMail.text).toContain('We added 100 gift points');
      // a member with the badge cannot ask again
      expect(
        await appError(() => badges.request(member.id, { links: LINKS })),
      ).toMatchObject({
        status: 409,
        body: { code: 'ALREADY_EXISTS' },
      });
    });

    it('removes the badge: REVOKED, points kept, wait 7 days, a second approval gives no bonus', async () => {
      const member = await insertUser(dataSource);
      const first = await badges.request(member.id, { links: LINKS });
      await badges.approve(first.id, admin.id);

      const revoked = await badges.removeBadge(
        member.id,
        admin.id,
        'Profile links were removed.',
      );

      expect(revoked).toMatchObject({
        id: first.id,
        status: 'REVOKED',
        revokedReason: 'Profile links were removed.',
        revokedBy: { id: admin.id },
      });
      let after = await reloadUser(dataSource, member.id);
      expect(after.verifiedBadgeAt).toBeNull();
      expect(after.pointsAvailable).toBe(100); // no points taken back
      expect(mail.to(member.email).map((m) => m.subject)).toContain(
        'Your verified badge was removed',
      );

      expect(
        await appError(() => badges.request(member.id, { links: LINKS })),
      ).toMatchObject({
        status: 422,
        body: { code: 'BADGE_REAPPLY_TOO_SOON' },
      });

      await ageDecision(member.id, 8);
      const second = await badges.request(member.id, { links: LINKS });
      mail.clear();
      await badges.approve(second.id, admin.id);

      after = await reloadUser(dataSource, member.id);
      expect(after.verifiedBadgeAt).toBeInstanceOf(Date);
      expect(after.pointsAvailable).toBe(100);
      expect(await badgeBonusRows(member.id)).toBe(1);
      const [secondMail] = mail.to(member.email);
      expect(await notificationRecipients(dataSource, 'BADGE_REMOVED', {})).toEqual([member.email]);
      expect(secondMail.subject).toBe('You have the verified badge');
      expect(secondMail.text).not.toContain('gift points'); // no second bonus

      // ADM-11: each decision in the admin actions log, in order.
      expect(await adminActions(dataSource)).toEqual([
        {
          admin_id: admin.id,
          action: 'BADGE_APPROVED',
          target_type: 'verification_request',
          target_id: first.id,
          details: { userId: member.id, bonusPoints: 100 },
        },
        {
          admin_id: admin.id,
          action: 'BADGE_REMOVED',
          target_type: 'user',
          target_id: member.id,
          details: {
            requestId: first.id,
            reason: 'Profile links were removed.',
          },
        },
        {
          admin_id: admin.id,
          action: 'BADGE_APPROVED',
          target_type: 'verification_request',
          target_id: second.id,
          details: { userId: member.id, bonusPoints: 0 },
        },
      ]);
    });

    it('cannot remove a badge the member does not have: 409, unknown member 404', async () => {
      const member = await insertUser(dataSource);

      expect(
        await appError(() => badges.removeBadge(member.id, admin.id, REASON)),
      ).toMatchObject({
        status: 409,
        body: { code: 'INVALID_STATE_TRANSITION' },
      });
      expect(
        await appError(() =>
          badges.removeBadge(
            '00000000-0000-4000-8000-000000000000',
            admin.id,
            REASON,
          ),
        ),
      ).toMatchObject({ status: 404 });
    });
  });

  describe('admin queue (ADM-12)', () => {
    it('lists PENDING by default, oldest first, with the member contact card', async () => {
      const older = await insertUser(dataSource, { fullName: 'Older' });
      const newer = await insertUser(dataSource, { fullName: 'Newer' });
      const decided = await insertUser(dataSource);
      await badges.request(older.id, { links: LINKS });
      await badges.request(newer.id, { links: LINKS });
      const r = await badges.request(decided.id, { links: LINKS });
      await badges.reject(r.id, admin.id, REASON);

      const page = await badges.list({
        status: 'PENDING',
        page: 1,
        pageSize: 20,
      });

      expect(page.meta).toEqual({ page: 1, pageSize: 20, total: 2 });
      expect(page.data.map((d) => d.user.fullName)).toEqual(['Older', 'Newer']);
      expect(page.data[0].user).toEqual({
        id: older.id,
        fullName: 'Older',
        photoUrl: null,
        ratingAvg: 0,
        ratingCount: 0,
        hasVerifiedBadge: false,
        email: older.email,
        phone: older.phone,
      });
      expect(await badges.countPending()).toBe(2);
      expect(
        (await badges.list({ status: 'REJECTED', page: 1, pageSize: 20 })).meta
          .total,
      ).toBe(1);
    });
  });
});
