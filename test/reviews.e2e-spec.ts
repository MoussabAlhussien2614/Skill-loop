import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test, type TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { Booking } from '../src/bookings/booking.entity.js';
import { BookingsService } from '../src/bookings/bookings.service.js';
import { AppException } from '../src/common/app.exception.js';
import { AdminDisputesService } from '../src/disputes/admin-disputes.service.js';
import { DisputesModule } from '../src/disputes/disputes.module.js';
import { DisputesService } from '../src/disputes/disputes.service.js';
import { MailTransport } from '../src/mail/mail.transport.js';
import { AdminReviewsService } from '../src/reviews/admin-reviews.service.js';
import { Review } from '../src/reviews/review.entity.js';
import { ReviewsModule } from '../src/reviews/reviews.module.js';
import { ReviewsService } from '../src/reviews/reviews.service.js';
import { Service } from '../src/services/service.entity.js';
import { LocalStorageService } from '../src/storage/local-storage.service.js';
import { User } from '../src/users/user.entity.js';
import { adminActions } from './helpers/admin.js';
import {
  mailConfigModule,
  MemoryMailTransport,
} from './helpers/memory-mail.js';
import {
  insertUser,
  reloadUser,
  resetDatabase,
  testDatabaseModule,
} from './helpers/test-db.js';

const LANGUAGES = '5e0c7a10-0000-4000-8000-000000000001';
const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const NOTE = 'Free on weekday evenings, want IELTS speaking practice.';
const PAGE = { page: 1, pageSize: 20 };

async function appError(
  fn: () => Promise<unknown>,
): Promise<{ status: number; code: string }> {
  const error = await fn().then(
    () => {
      throw new Error('expected an AppException');
    },
    (e: unknown) => e,
  );
  if (!(error instanceof AppException)) throw error;
  return {
    status: error.getStatus(),
    code: (error.getResponse() as { code: string }).code,
  };
}

const codeOf = (outcome: PromiseSettledResult<unknown>) =>
  outcome.status === 'rejected'
    ? ((outcome.reason as AppException).getResponse() as { code: string }).code
    : 'OK';

describe('Reviews (real database)', () => {
  let moduleRef: TestingModule;
  let dataSource: DataSource;
  let bookings: BookingsService;
  let reviews: ReviewsService;
  let adminReviews: AdminReviewsService;
  let disputes: DisputesService;
  let adminDisputes: AdminDisputesService;
  let root: string;

  let reem: User; // provider
  let samer: User; // receiver
  let boss: User; // admin
  let service: Service;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'skill-loop-reviews-'));
    moduleRef = await Test.createTestingModule({
      imports: [
        mailConfigModule(),
        testDatabaseModule(),
        ReviewsModule,
        DisputesModule,
      ],
    })
      .overrideProvider(MailTransport)
      .useValue(new MemoryMailTransport())
      .overrideProvider(LocalStorageService)
      .useValue(
        new LocalStorageService({
          root,
          signingKey: 'r'.repeat(32),
          apiUrl: 'http://api.test',
        }),
      )
      .compile();
    dataSource = moduleRef.get(DataSource);
    bookings = moduleRef.get(BookingsService);
    reviews = moduleRef.get(ReviewsService);
    adminReviews = moduleRef.get(AdminReviewsService);
    disputes = moduleRef.get(DisputesService);
    adminDisputes = moduleRef.get(AdminDisputesService);
  });

  afterAll(async () => {
    await moduleRef.close();
    await rm(root, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await resetDatabase(dataSource);
    reem = await insertUser(dataSource, { fullName: 'Reem' });
    samer = await insertUser(dataSource, {
      fullName: 'Samer',
      pointsAvailable: 1000,
    });
    boss = await insertUser(dataSource, { fullName: 'Boss', role: 'ADMIN' });
    service = await newService(reem);
  });

  // --- helpers ---------------------------------------------------------------

  const newService = (provider: User, title = 'IELTS speaking practice') => {
    const repo = dataSource.getRepository(Service);
    return repo.save(
      repo.create({
        providerId: provider.id,
        categoryId: LANGUAGES,
        title,
        description: 'A service used by the reviews tests, long enough.',
        type: 'SESSION',
        durationMinutes: 60,
        level: 'INTERMEDIATE',
        mode: 'ONLINE',
        pricePoints: 100,
        suggestedPoints: 100,
      }),
    );
  };

  /** Through the real flow: booked, accepted, delivered and confirmed by the receiver. */
  const completedBooking = async (receiver = samer, on = service) => {
    const created = await bookings.create(receiver.id, {
      serviceId: on.id,
      note: NOTE,
    });
    await bookings.accept(on.providerId, created.id);
    await bookings.deliver(on.providerId, created.id, {});
    await bookings.confirm(receiver.id, created.id);
    return created.id;
  };

  /** Through the real flow: delivered, disputed, answered and split by the admin. */
  const resolvedBooking = async () => {
    const created = await bookings.create(samer.id, {
      serviceId: service.id,
      note: NOTE,
    });
    await bookings.accept(reem.id, created.id);
    await bookings.deliver(reem.id, created.id, {});
    const dispute = await disputes.open(
      samer.id,
      created.id,
      {
        reason: 'POOR_QUALITY',
        description: 'Half of the session was off topic, sadly.',
      },
      [],
    );
    await disputes.respond(
      reem.id,
      dispute.id,
      { response: 'We covered the main points.' },
      [],
    );
    await adminDisputes.resolve(boss.id, dispute.id, {
      decision: 'SPLIT',
      receiverPercent: 50,
      adminNote: 'Half the session happened.',
    });
    return { bookingId: created.id, disputeId: dispute.id };
  };

  const endedDaysAgo = (bookingId: string, ms: number) =>
    dataSource
      .getRepository(Booking)
      .update({ id: bookingId }, { completedAt: new Date(Date.now() - ms) });
  const rating = async (user: User) => {
    const fresh = await reloadUser(dataSource, user.id);
    return [fresh.ratingAvg, fresh.ratingCount];
  };
  const serviceRating = async (id = service.id) => {
    const fresh = await dataSource
      .getRepository(Service)
      .findOneByOrFail({ id });
    return [fresh.ratingAvg, fresh.ratingCount];
  };
  const memberWithPoints = (fullName: string) =>
    insertUser(dataSource, { fullName, pointsAvailable: 1000 });

  // --- create ----------------------------------------------------------------

  describe('create (REV-01..03, REV-05, REV-06)', () => {
    it("the receiver's review rates the provider and the service; REVIEW moves to the other side only", async () => {
      const bookingId = await completedBooking();
      expect((await bookings.get(samer.id, bookingId)).allowedActions).toEqual([
        'REVIEW',
      ]);

      const review = await reviews.create(samer.id, bookingId, {
        rating: 4,
        comment: 'Very patient and well prepared.',
      });

      expect(review).toMatchObject({
        bookingId,
        serviceId: service.id,
        reviewerRole: 'RECEIVER',
        reviewer: { id: samer.id, fullName: 'Samer' },
        rating: 4,
        comment: 'Very patient and well prepared.',
      });
      expect(review).not.toHaveProperty('isHidden');
      expect(await rating(reem)).toEqual([4, 1]);
      expect(await serviceRating()).toEqual([4, 1]);
      expect(await rating(samer)).toEqual([0, 0]);

      const mine = await bookings.get(samer.id, bookingId);
      expect(mine).toMatchObject({
        myReviewSubmitted: true,
        allowedActions: [],
      });
      const theirs = await bookings.get(reem.id, bookingId);
      expect(theirs).toMatchObject({
        myReviewSubmitted: false,
        allowedActions: ['REVIEW'],
      });
    });

    it("the provider's review rates the receiver only, never the service", async () => {
      const bookingId = await completedBooking();

      const review = await reviews.create(reem.id, bookingId, {
        rating: 5,
        comment: null,
      });

      expect(review).toMatchObject({
        reviewerRole: 'PROVIDER',
        reviewer: { id: reem.id },
        comment: null,
      });
      expect(await rating(samer)).toEqual([5, 1]);
      expect(await rating(reem)).toEqual([0, 0]);
      expect(await serviceRating()).toEqual([0, 0]);
    });

    it('averages are recalculated with 2 decimals, and a member counts reviews from both roles', async () => {
      const lina = await memberWithPoints('Lina');
      const omar = await memberWithPoints('Omar');
      const first = await completedBooking(samer);
      const second = await completedBooking(lina);
      const third = await completedBooking(omar);

      await reviews.create(samer.id, first, { rating: 5, comment: null });
      await reviews.create(lina.id, second, { rating: 4, comment: null });
      expect(await serviceRating()).toEqual([4.5, 2]);
      await reviews.create(omar.id, third, { rating: 4, comment: null });
      expect(await serviceRating()).toEqual([4.33, 3]);
      expect(await rating(reem)).toEqual([4.33, 3]);

      // Reem as a receiver of Samer's service: her member rating mixes both roles.
      const samersService = await newService(samer, 'Logo design basics');
      await dataSource
        .getRepository(User)
        .update({ id: reem.id }, { pointsAvailable: 500 });
      const reverse = await completedBooking(reem, samersService);
      await reviews.create(samer.id, reverse, { rating: 1, comment: null });
      expect(await rating(reem)).toEqual([3.5, 4]); // (5 + 4 + 4 + 1) / 4
      expect(await serviceRating()).toEqual([4.33, 3]); // a provider's review never counts
    });

    it('404 for an unknown or malformed booking, 403 for someone else, 409 before the booking is finished', async () => {
      const bookingId = await completedBooking();
      const stranger = await insertUser(dataSource, { fullName: 'Stranger' });

      expect(
        await appError(() =>
          reviews.create(samer.id, 'not-a-uuid', { rating: 5, comment: null }),
        ),
      ).toEqual({ status: 404, code: 'NOT_FOUND' });
      expect(
        await appError(() =>
          reviews.create(samer.id, crypto.randomUUID(), {
            rating: 5,
            comment: null,
          }),
        ),
      ).toEqual({ status: 404, code: 'NOT_FOUND' });
      expect(
        await appError(() =>
          reviews.create(stranger.id, bookingId, { rating: 5, comment: null }),
        ),
      ).toEqual({ status: 403, code: 'FORBIDDEN' });

      const open = await bookings.create(samer.id, {
        serviceId: (await newService(reem, 'Business English')).id,
        note: NOTE,
      });
      await bookings.accept(reem.id, open.id);
      await bookings.deliver(reem.id, open.id, {});
      expect(
        await appError(() =>
          reviews.create(samer.id, open.id, { rating: 5, comment: null }),
        ),
      ).toEqual({ status: 409, code: 'INVALID_STATE_TRANSITION' });
      expect(await dataSource.getRepository(Review).count()).toBe(0);
    });

    it('409 ALREADY_REVIEWED the second time, and the rating keeps the first review', async () => {
      const bookingId = await completedBooking();
      await reviews.create(samer.id, bookingId, { rating: 2, comment: null });

      expect(
        await appError(() =>
          reviews.create(samer.id, bookingId, { rating: 5, comment: null }),
        ),
      ).toEqual({ status: 409, code: 'ALREADY_REVIEWED' });
      expect(await rating(reem)).toEqual([2, 1]);
    });

    it('the window (14 days after completedAt) includes its last minute and closes right after', async () => {
      const inside = await completedBooking();
      await endedDaysAgo(inside, 14 * DAY - MINUTE);
      expect((await bookings.get(samer.id, inside)).allowedActions).toEqual([
        'REVIEW',
      ]);
      await reviews.create(samer.id, inside, { rating: 5, comment: null });

      const outside = await completedBooking(
        await memberWithPoints('Lina'),
        await newService(reem, 'Business English'),
      );
      const booking = await dataSource
        .getRepository(Booking)
        .findOneByOrFail({ id: outside });
      await endedDaysAgo(outside, 14 * DAY + MINUTE);
      expect(
        (await bookings.get(booking.receiverId, outside)).allowedActions,
      ).toEqual([]);
      expect(
        await appError(() =>
          reviews.create(booking.receiverId, outside, {
            rating: 5,
            comment: null,
          }),
        ),
      ).toEqual({ status: 422, code: 'REVIEW_WINDOW_CLOSED' });
    });

    it("RESOLVED: both sides can review, and the 14 days count from the dispute's resolvedAt", async () => {
      const { bookingId, disputeId } = await resolvedBooking();
      const booking = await bookings.get(samer.id, bookingId);
      expect(booking).toMatchObject({
        status: 'RESOLVED',
        completedAt: null,
        allowedActions: ['REVIEW'],
      });

      // Resolved 13 days ago: still open.
      await dataSource.query(
        `UPDATE "disputes" SET "resolved_at" = now() - interval '13 days' WHERE "id" = $1`,
        [disputeId],
      );
      await reviews.create(reem.id, bookingId, { rating: 3, comment: null });

      // Resolved 15 days ago: closed, even though the booking row changed recently.
      await dataSource.query(
        `UPDATE "disputes" SET "resolved_at" = now() - interval '15 days' WHERE "id" = $1`,
        [disputeId],
      );
      expect((await bookings.get(samer.id, bookingId)).allowedActions).toEqual(
        [],
      );
      expect(
        await appError(() =>
          reviews.create(samer.id, bookingId, { rating: 5, comment: null }),
        ),
      ).toEqual({ status: 422, code: 'REVIEW_WINDOW_CLOSED' });
      expect(await rating(samer)).toEqual([3, 1]);
    });
  });

  // --- concurrency -----------------------------------------------------------

  describe('concurrency', () => {
    it('the same side reviewing twice at once: one review, the other ALREADY_REVIEWED', async () => {
      const bookingId = await completedBooking();

      const outcomes = await Promise.allSettled([
        reviews.create(samer.id, bookingId, { rating: 5, comment: null }),
        reviews.create(samer.id, bookingId, { rating: 1, comment: null }),
      ]);

      expect(outcomes.map(codeOf).sort()).toEqual(['ALREADY_REVIEWED', 'OK']);
      expect(
        await dataSource.getRepository(Review).countBy({ bookingId }),
      ).toBe(1);
      expect((await rating(reem))[1]).toBe(1);
    });

    it('several reviews of the same member and service at once still end with the right average', async () => {
      const receivers = [samer];
      for (const name of ['Lina', 'Omar', 'Hala']) {
        receivers.push(await memberWithPoints(name));
      }
      const bookingIds: string[] = [];
      for (const receiver of receivers) {
        bookingIds.push(await completedBooking(receiver));
      }

      const stars = [5, 4, 2, 1];
      await Promise.all(
        receivers.map((receiver, i) =>
          reviews.create(receiver.id, bookingIds[i], {
            rating: stars[i],
            comment: null,
          }),
        ),
      );

      expect(await rating(reem)).toEqual([3, 4]);
      expect(await serviceRating()).toEqual([3, 4]);
    });
  });

  // --- lists -----------------------------------------------------------------

  describe('public lists (REV-07)', () => {
    it("a member's list: visible reviews they received, newest first, paginated", async () => {
      const lina = await memberWithPoints('Lina');
      const first = await completedBooking(samer);
      const second = await completedBooking(lina);
      const older = await reviews.create(samer.id, first, {
        rating: 5,
        comment: 'Great',
      });
      const newer = await reviews.create(lina.id, second, {
        rating: 3,
        comment: null,
      });
      await reviews.create(reem.id, first, { rating: 4, comment: null }); // Samer received it

      const page = await reviews.listForMember(reem.id, PAGE);
      expect(page.meta).toEqual({ page: 1, pageSize: 20, total: 2 });
      expect(page.data.map((r) => r.id)).toEqual([newer.id, older.id]);
      expect(page.data[0].reviewer).toMatchObject({ fullName: 'Lina' });

      const second1 = await reviews.listForMember(reem.id, {
        page: 2,
        pageSize: 1,
      });
      expect(second1.data.map((r) => r.id)).toEqual([older.id]);
      expect(second1.meta.total).toBe(2);
    });

    it("a service's list: only receivers' reviews", async () => {
      const bookingId = await completedBooking();
      const receiverReview = await reviews.create(samer.id, bookingId, {
        rating: 5,
        comment: null,
      });
      await reviews.create(reem.id, bookingId, { rating: 4, comment: null });

      const page = await reviews.listForService(service.id, PAGE);
      expect(page.data.map((r) => r.id)).toEqual([receiverReview.id]);
      expect(page.meta.total).toBe(1);
    });

    it('404 for an unknown or suspended member, and for an unknown service or a suspended provider', async () => {
      expect(
        await appError(() => reviews.listForMember(crypto.randomUUID(), PAGE)),
      ).toEqual({ status: 404, code: 'NOT_FOUND' });
      expect(await appError(() => reviews.listForMember('nope', PAGE))).toEqual(
        { status: 404, code: 'NOT_FOUND' },
      );
      expect(
        await appError(() => reviews.listForService(crypto.randomUUID(), PAGE)),
      ).toEqual({ status: 404, code: 'NOT_FOUND' });

      await dataSource
        .getRepository(User)
        .update({ id: reem.id }, { status: 'SUSPENDED' });
      expect(
        await appError(() => reviews.listForMember(reem.id, PAGE)),
      ).toEqual({ status: 404, code: 'NOT_FOUND' });
      expect(
        await appError(() => reviews.listForService(service.id, PAGE)),
      ).toEqual({ status: 404, code: 'NOT_FOUND' });
    });
  });

  // --- admin -----------------------------------------------------------------

  describe('hide / unhide (REV-04, ADM-08)', () => {
    it('hiding removes the review from the lists and the averages; unhiding puts it back', async () => {
      const lina = await memberWithPoints('Lina');
      const first = await completedBooking(samer);
      const second = await completedBooking(lina);
      const harsh = await reviews.create(samer.id, first, {
        rating: 1,
        comment: 'Rude words here',
      });
      await reviews.create(lina.id, second, { rating: 5, comment: null });
      expect(await rating(reem)).toEqual([3, 2]);

      const hidden = await adminReviews.setHidden(boss.id, harsh.id, true);
      expect(hidden).toMatchObject({ id: harsh.id, isHidden: true });
      expect(await rating(reem)).toEqual([5, 1]);
      expect(await serviceRating()).toEqual([5, 1]);
      expect(
        (await reviews.listForMember(reem.id, PAGE)).data.map((r) => r.id),
      ).not.toContain(harsh.id);
      expect((await reviews.listForService(service.id, PAGE)).meta.total).toBe(
        1,
      );

      // The same value again changes nothing.
      await adminReviews.setHidden(boss.id, harsh.id, true);
      expect(await rating(reem)).toEqual([5, 1]);

      const shown = await adminReviews.setHidden(boss.id, harsh.id, false);
      expect(shown.isHidden).toBe(false);
      expect(await rating(reem)).toEqual([3, 2]);
      expect(await serviceRating()).toEqual([3, 2]);

      // ADM-11: one log row per real change (the repeat wrote none).
      expect(await adminActions(dataSource)).toMatchObject([
        { admin_id: boss.id, action: 'REVIEW_HIDDEN', target_id: harsh.id },
        { admin_id: boss.id, action: 'REVIEW_UNHIDDEN', target_id: harsh.id },
      ]);
    });

    it("hiding a provider's review recalculates only the receiver", async () => {
      const bookingId = await completedBooking();
      const review = await reviews.create(reem.id, bookingId, {
        rating: 2,
        comment: null,
      });

      await adminReviews.setHidden(boss.id, review.id, true);

      expect(await rating(samer)).toEqual([0, 0]);
      expect(await serviceRating()).toEqual([0, 0]);
    });

    it('404 for an unknown or malformed review', async () => {
      expect(
        await appError(() =>
          adminReviews.setHidden(boss.id, crypto.randomUUID(), true),
        ),
      ).toEqual({ status: 404, code: 'NOT_FOUND' });
      expect(
        await appError(() => adminReviews.setHidden(boss.id, 'nope', true)),
      ).toEqual({ status: 404, code: 'NOT_FOUND' });
    });
  });
});
