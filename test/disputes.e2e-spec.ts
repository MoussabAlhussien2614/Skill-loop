import { readdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test, type TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { Booking } from '../src/bookings/booking.entity.js';
import { BookingsJobsService } from '../src/bookings/bookings-jobs.service.js';
import { BookingsService } from '../src/bookings/bookings.service.js';
import { AppException } from '../src/common/app.exception.js';
import { AdminDisputesService } from '../src/disputes/admin-disputes.service.js';
import { Dispute } from '../src/disputes/dispute.entity.js';
import { DisputesModule } from '../src/disputes/disputes.module.js';
import { DisputesService } from '../src/disputes/disputes.service.js';
import type { UploadedImage } from '../src/disputes/evidence-files.interceptor.js';
import { MailTransport } from '../src/mail/mail.transport.js';
import { notificationRecipients } from './helpers/notifications.js';
import { Service } from '../src/services/service.entity.js';
import { LocalStorageService } from '../src/storage/local-storage.service.js';
import type { User } from '../src/users/user.entity.js';
import { WalletTransaction } from '../src/wallet/wallet-transaction.entity.js';
import { adminActions } from './helpers/admin.js';
import { JPEG, PNG, SVG } from './helpers/images.js';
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
const HOUR = 60 * 60 * 1000;
const NOTE = 'Free on weekday evenings, want IELTS speaking practice.';
const DESCRIPTION = 'The provider did not join the call at the agreed time.';

const image = (buffer: Buffer, name = 'shot.png'): UploadedImage => ({
  buffer,
  size: buffer.length,
  originalname: name,
});

async function appError(
  fn: () => Promise<unknown>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const error = await fn().then(
    () => {
      throw new Error('expected an AppException');
    },
    (e: unknown) => e,
  );
  if (!(error instanceof AppException)) throw error;
  return {
    status: error.getStatus(),
    body: error.getResponse() as Record<string, unknown>,
  };
}

const codeOf = (outcome: PromiseSettledResult<unknown>) =>
  outcome.status === 'rejected'
    ? ((outcome.reason as AppException).getResponse() as { code: string }).code
    : 'OK';

describe('Disputes (real database)', () => {
  let moduleRef: TestingModule;
  let dataSource: DataSource;
  let bookings: BookingsService;
  let disputes: DisputesService;
  let admin: AdminDisputesService;
  let jobs: BookingsJobsService;
  let root: string;
  const mail = new MemoryMailTransport();

  let reem: User; // provider
  let samer: User; // receiver
  let boss: User; // admin

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'skill-loop-disputes-'));
    moduleRef = await Test.createTestingModule({
      imports: [mailConfigModule(), testDatabaseModule(), DisputesModule],
    })
      .overrideProvider(MailTransport)
      .useValue(mail)
      .overrideProvider(LocalStorageService)
      .useValue(
        new LocalStorageService({
          root,
          signingKey: 'd'.repeat(32),
          apiUrl: 'http://api.test',
        }),
      )
      .compile();
    dataSource = moduleRef.get(DataSource);
    bookings = moduleRef.get(BookingsService);
    disputes = moduleRef.get(DisputesService);
    admin = moduleRef.get(AdminDisputesService);
    jobs = moduleRef.get(BookingsJobsService);
  });

  afterAll(async () => {
    await moduleRef.close();
    await rm(root, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await resetDatabase(dataSource);
    await rm(join(root, 'disputes'), { recursive: true, force: true });
    mail.clear();
    reem = await insertUser(dataSource, {
      fullName: 'Reem',
      phone: '+962791234567',
    });
    samer = await insertUser(dataSource, {
      fullName: 'Samer',
      pointsAvailable: 300,
    });
    boss = await insertUser(dataSource, { fullName: 'Boss', role: 'ADMIN' });
  });

  // --- helpers ---------------------------------------------------------------

  const storedFiles = async () =>
    readdir(join(root, 'disputes')).catch(() => [] as string[]);
  const walletRows = (userId: string) =>
    dataSource
      .getRepository(WalletTransaction)
      .find({ where: { userId }, order: { createdAt: 'ASC' } });
  const balance = async (user: User) => {
    const fresh = await reloadUser(dataSource, user.id);
    return [fresh.pointsAvailable, fresh.pointsHeld];
  };
  const subjects = (user: User) => mail.to(user.email).map((m) => m.subject);
  const setBooking = (id: string, changes: Partial<Booking>) =>
    dataSource.getRepository(Booking).update({ id }, changes);
  const ageDispute = (id: string, hours: number) =>
    dataSource.query(
      `UPDATE "disputes" SET "created_at" = now() - make_interval(hours => $2) WHERE "id" = $1`,
      [id, hours],
    );

  /** A booking moved to DELIVERED (or ACCEPTED) through the real bookings flow, so the points are held. */
  const bookingIn = async (status: 'ACCEPTED' | 'DELIVERED', price = 100) => {
    const repo = dataSource.getRepository(Service);
    const service = await repo.save(
      repo.create({
        providerId: reem.id,
        categoryId: LANGUAGES,
        title: 'IELTS speaking practice',
        description: 'A service used by the disputes tests, long enough.',
        type: 'SESSION',
        durationMinutes: 60,
        level: 'INTERMEDIATE',
        mode: 'ONLINE',
        pricePoints: price,
        suggestedPoints: price,
      }),
    );
    const created = await bookings.create(samer.id, {
      serviceId: service.id,
      note: NOTE,
    });
    await bookings.accept(reem.id, created.id);
    if (status === 'DELIVERED') await bookings.deliver(reem.id, created.id, {});
    return created.id;
  };
  const open = (bookingId: string, files: UploadedImage[] = []) =>
    disputes.open(
      samer.id,
      bookingId,
      { reason: 'PROVIDER_NO_SHOW', description: DESCRIPTION },
      files,
    );
  /** An open dispute the admin may decide now (the provider already answered). */
  const answeredDispute = async (price = 100) => {
    const bookingId = await bookingIn('DELIVERED', price);
    const dispute = await open(bookingId);
    await disputes.respond(
      reem.id,
      dispute.id,
      { response: 'I was there for 20 minutes.' },
      [],
    );
    return { bookingId, disputeId: dispute.id };
  };

  // --- open ------------------------------------------------------------------

  describe('open (9.3 #12, #13; DISP-01..03)', () => {
    it('from DELIVERED: DISPUTED, timer stopped, points frozen, signed image links, provider and admins emailed', async () => {
      const bookingId = await bookingIn('DELIVERED');

      const dispute = await open(bookingId, [image(PNG), image(JPEG, 'b.jpg')]);

      expect(dispute).toMatchObject({
        bookingId,
        status: 'OPEN',
        reason: 'PROVIDER_NO_SHOW',
        providerResponse: null,
        decision: null,
      });
      expect(dispute.receiverImages).toHaveLength(2);
      expect(await notificationRecipients(dataSource, 'DISPUTE_OPENED', { disputeId: dispute.id })).toEqual([reem.email]);
      expect(await notificationRecipients(dataSource, 'DISPUTE_QUEUED', { disputeId: dispute.id })).toEqual([boss.email]);
      expect(dispute.receiverImages[0]).toMatch(
        /^http:\/\/api\.test\/api\/v1\/files\/disputes\/[0-9a-f-]{36}\.png\?expires=\d+&signature=/,
      );
      expect(dispute).not.toHaveProperty('receiver'); // the member view has no contacts
      expect(await storedFiles()).toHaveLength(2);

      const booking = await bookings.get(samer.id, bookingId);
      expect(booking).toMatchObject({
        status: 'DISPUTED',
        autoCompleteAt: null,
        disputeId: dispute.id,
        allowedActions: [],
      });
      expect(booking.events.at(-1)).toMatchObject({
        action: 'DISPUTED',
        fromStatus: 'DELIVERED',
        actorRole: 'RECEIVER',
      });
      expect((await bookings.get(reem.id, bookingId)).allowedActions).toEqual([
        'RESPOND_TO_DISPUTE',
      ]);
      expect(await balance(samer)).toEqual([200, 100]); // still held

      await vi.waitFor(() => {
        expect(subjects(reem)).toContain(
          'Dispute opened: IELTS speaking practice',
        );
        expect(subjects(boss)).toContain(
          'New dispute: IELTS speaking practice',
        );
      });
    });

    it('from ACCEPTED only once the agreed date has passed; never after the auto-complete time', async () => {
      const accepted = await bookingIn('ACCEPTED');
      await setBooking(accepted, { scheduledAt: new Date(Date.now() + HOUR) });
      expect((await appError(() => open(accepted))).body.code).toBe(
        'INVALID_STATE_TRANSITION',
      );
      await setBooking(accepted, { scheduledAt: new Date(Date.now() - HOUR) });
      await expect(open(accepted)).resolves.toMatchObject({ status: 'OPEN' });

      const late = await bookingIn('DELIVERED');
      await setBooking(late, { autoCompleteAt: new Date(Date.now() - 1000) });
      expect((await appError(() => open(late))).body.code).toBe(
        'INVALID_STATE_TRANSITION',
      );
    });

    it('only the receiver: 403 for the provider and strangers, 404 for unknown bookings', async () => {
      const bookingId = await bookingIn('DELIVERED');
      const stranger = await insertUser(dataSource);
      const asOther = (user: User) =>
        disputes.open(
          user.id,
          bookingId,
          { reason: 'OTHER', description: DESCRIPTION },
          [],
        );

      expect((await appError(() => asOther(reem))).status).toBe(403);
      expect((await appError(() => asOther(stranger))).status).toBe(403);
      expect(
        (
          await appError(() =>
            disputes.open(
              samer.id,
              'not-a-uuid',
              { reason: 'OTHER', description: DESCRIPTION },
              [],
            ),
          )
        ).status,
      ).toBe(404);
    });

    it('409 DISPUTE_EXISTS the second time', async () => {
      const bookingId = await bookingIn('DELIVERED');
      await open(bookingId);

      expect(await appError(() => open(bookingId))).toMatchObject({
        status: 409,
        body: { code: 'DISPUTE_EXISTS' },
      });
    });

    it('three opens at once: one dispute, and the losers leave no files behind', async () => {
      const bookingId = await bookingIn('DELIVERED');

      const outcomes = await Promise.allSettled(
        [1, 2, 3].map(() => open(bookingId, [image(PNG)])),
      );

      expect(outcomes.map(codeOf).filter((c) => c === 'OK')).toHaveLength(1);
      expect(
        outcomes
          .map(codeOf)
          .filter((c) => c !== 'OK')
          .every((c) => c === 'DISPUTE_EXISTS'),
      ).toBe(true);
      expect(
        await dataSource.getRepository(Dispute).countBy({ bookingId }),
      ).toBe(1);
      expect(await storedFiles()).toHaveLength(1);
    });

    it('400 on images: a non-image (whatever its name), or more than dispute.max_images; nothing saved', async () => {
      const bookingId = await bookingIn('DELIVERED');
      expect(
        await appError(() => open(bookingId, [image(SVG, 'cute.png')])),
      ).toMatchObject({
        status: 400,
        body: {
          code: 'VALIDATION_ERROR',
          details: [
            {
              field: 'images',
              message: 'Only JPG, PNG or WEBP images are allowed',
            },
          ],
        },
      });

      await dataSource.query(
        `UPDATE "settings" SET "value" = '1' WHERE "key" = 'dispute.max_images'`,
      );
      try {
        expect(
          (await appError(() => open(bookingId, [image(PNG), image(PNG)])))
            .body,
        ).toMatchObject({
          details: [{ field: 'images', message: 'At most 1 images' }],
        });
      } finally {
        await dataSource.query(
          `UPDATE "settings" SET "value" = '5' WHERE "key" = 'dispute.max_images'`,
        );
      }
      expect(await storedFiles()).toEqual([]);
      expect(
        (
          await dataSource
            .getRepository(Booking)
            .findOneByOrFail({ id: bookingId })
        ).status,
      ).toBe('DELIVERED');
    });

    it('the auto-complete job never touches a disputed booking', async () => {
      const bookingId = await bookingIn('DELIVERED');
      await open(bookingId);
      await setBooking(bookingId, {
        autoCompleteAt: new Date(Date.now() - 1000),
      });

      expect(await jobs.autoCompleteDue()).toBe(0);
      expect(await balance(reem)).toEqual([0, 0]);
    });
  });

  // --- respond ---------------------------------------------------------------

  describe('respond (DISP-04)', () => {
    it('the provider answers once, with images; the receiver and strangers cannot', async () => {
      const bookingId = await bookingIn('DELIVERED');
      const { id } = await open(bookingId);

      expect(
        (
          await appError(() =>
            disputes.respond(samer.id, id, { response: 'Me too' }, []),
          )
        ).status,
      ).toBe(403);

      const answered = await disputes.respond(
        reem.id,
        id,
        { response: 'I waited 20 minutes.' },
        [image(PNG)],
      );
      expect(answered).toMatchObject({
        providerResponse: 'I waited 20 minutes.',
      });
      expect(answered.providerImages).toHaveLength(1);
      expect(answered.providerRespondedAt).toBeInstanceOf(Date);
      expect((await bookings.get(reem.id, bookingId)).allowedActions).toEqual(
        [],
      );

      expect(
        await appError(() =>
          disputes.respond(reem.id, id, { response: 'Second try' }, [
            image(PNG),
          ]),
        ),
      ).toMatchObject({ status: 409, body: { code: 'ALREADY_EXISTS' } });
      expect(await storedFiles()).toHaveLength(1); // the refused second image was never kept
    });

    it('either side can read the dispute; strangers get 403', async () => {
      const bookingId = await bookingIn('DELIVERED');
      const { id } = await open(bookingId);
      const stranger = await insertUser(dataSource);

      await expect(disputes.get(reem.id, id)).resolves.toMatchObject({ id });
      await expect(disputes.get(samer.id, id)).resolves.toMatchObject({ id });
      expect((await appError(() => disputes.get(stranger.id, id))).status).toBe(
        403,
      );
      expect(
        (
          await appError(() =>
            disputes.get(samer.id, '00000000-0000-4000-8000-000000000000'),
          )
        ).status,
      ).toBe(404);
    });
  });

  // --- resolve ---------------------------------------------------------------

  describe('resolve (9.3 #14, 10.3, DISP-06..08)', () => {
    const decide = (
      disputeId: string,
      decision: 'REFUND_RECEIVER' | 'PAY_PROVIDER' | 'SPLIT',
      receiverPercent: number,
    ) =>
      admin.resolve(boss.id, disputeId, {
        decision,
        receiverPercent,
        adminNote: 'Decided after reading both sides.',
      });

    it('waits for the provider or 48 hours (DISP-06)', async () => {
      const bookingId = await bookingIn('DELIVERED');
      const { id } = await open(bookingId);

      const early = await appError(() => decide(id, 'SPLIT', 50));
      expect(early).toMatchObject({
        status: 409,
        body: { code: 'INVALID_STATE_TRANSITION' },
      });
      expect(String(early.body.message)).toContain(
        "Wait for the provider's response",
      );

      await ageDispute(id, 49);
      await expect(decide(id, 'SPLIT', 50)).resolves.toMatchObject({
        status: 'RESOLVED',
      });
    });

    it('SPLIT 60%: receiver gets 60 back, provider 40; booking RESOLVED; both emailed', async () => {
      const { bookingId, disputeId } = await answeredDispute();

      const resolved = await decide(disputeId, 'SPLIT', 60);
      expect(await notificationRecipients(dataSource, 'DISPUTE_RESOLVED', { disputeId, points: 60 })).toEqual([samer.email]);
      expect(await notificationRecipients(dataSource, 'DISPUTE_RESOLVED', { disputeId, points: 40 })).toEqual([reem.email]);

      expect(resolved).toMatchObject({
        status: 'RESOLVED',
        decision: 'SPLIT',
        receiverPercent: 60,
        adminNote: 'Decided after reading both sides.',
        resolvedBy: { id: boss.id },
        booking: { id: bookingId, status: 'RESOLVED' },
      });
      expect(resolved.events.at(-1)).toMatchObject({
        action: 'RESOLVED',
        actorRole: 'ADMIN',
        actor: { id: boss.id },
      });
      expect(await balance(samer)).toEqual([260, 0]);
      expect(await balance(reem)).toEqual([40, 0]);
      expect((await walletRows(samer.id)).at(-1)).toMatchObject({
        type: 'DISPUTE_REFUND',
        availableChange: 60,
        heldChange: -100,
      });
      expect(await walletRows(reem.id)).toMatchObject([
        { type: 'DISPUTE_EARNING', availableChange: 40 },
      ]);
      // ADM-11: the decision is in the admin actions log.
      expect(await adminActions(dataSource)).toEqual([
        {
          admin_id: boss.id,
          action: 'DISPUTE_RESOLVED',
          target_type: 'dispute',
          target_id: disputeId,
          details: {
            bookingId,
            decision: 'SPLIT',
            receiverPercent: 60,
            refundPoints: 60,
          },
        },
      ]);
      expect(
        (await reloadUser(dataSource, reem.id)).completedBookingsCount,
      ).toBe(0); // RESOLVED is not COMPLETED
      await vi.waitFor(() => {
        expect(subjects(samer)).toContain(
          'Dispute decided: IELTS speaking practice',
        );
        expect(subjects(reem)).toContain(
          'Dispute decided: IELTS speaking practice',
        );
      });
      expect(mail.to(samer.email).at(-1)!.text).toContain(
        '60 of 100 points were returned to you.',
      );
    });

    it('REFUND_RECEIVER writes no earning; PAY_PROVIDER releases the hold with 0 back', async () => {
      const refund = await answeredDispute();
      await decide(refund.disputeId, 'REFUND_RECEIVER', 100);
      expect(await balance(samer)).toEqual([300, 0]);
      expect(await walletRows(reem.id)).toEqual([]);

      const pay = await answeredDispute();
      await decide(pay.disputeId, 'PAY_PROVIDER', 0);
      expect(await balance(samer)).toEqual([200, 0]);
      expect(await balance(reem)).toEqual([100, 0]);
      expect((await walletRows(samer.id)).at(-1)).toMatchObject({
        type: 'DISPUTE_REFUND',
        availableChange: 0,
        heldChange: -100,
      });
    });

    it('rounds the refund: 33% of 155 is 51 back, 104 to the provider', async () => {
      const { disputeId } = await answeredDispute(155);

      await decide(disputeId, 'SPLIT', 33);

      expect(await balance(samer)).toEqual([196, 0]); // 300 - 155 + 51
      expect(await balance(reem)).toEqual([104, 0]);
    });

    it('an admin cannot decide a dispute on their own booking', async () => {
      const { disputeId } = await answeredDispute();
      await dataSource.query(
        `UPDATE "users" SET "role" = 'ADMIN' WHERE "id" = $1`,
        [reem.id],
      );

      expect(
        (
          await appError(() =>
            admin.resolve(reem.id, disputeId, {
              decision: 'PAY_PROVIDER',
              receiverPercent: 0,
              adminNote: 'I win this one, clearly.',
            }),
          )
        ).status,
      ).toBe(403);
    });

    it('two decisions at once: one payout, the other 409', async () => {
      const { disputeId } = await answeredDispute();

      const outcomes = await Promise.allSettled([
        decide(disputeId, 'SPLIT', 50),
        decide(disputeId, 'REFUND_RECEIVER', 100),
      ]);

      expect(outcomes.map(codeOf).sort()).toEqual([
        'INVALID_STATE_TRANSITION',
        'OK',
      ]);
      const [available, held] = await balance(samer);
      expect(held).toBe(0);
      expect([250, 300]).toContain(available);
      expect(
        (await walletRows(samer.id)).filter((r) => r.type === 'DISPUTE_REFUND'),
      ).toHaveLength(1);
    });
  });

  // --- admin views -----------------------------------------------------------

  describe('admin views (ADM-04, DISP-05)', () => {
    it('lists OPEN disputes oldest first with contacts, the booking and its history', async () => {
      const first = await open(await bookingIn('DELIVERED'));
      await ageDispute(first.id, 2);
      const second = await open(await bookingIn('DELIVERED'));

      const page = await admin.list({ status: 'OPEN', page: 1, pageSize: 20 });

      expect(page.meta.total).toBe(2);
      expect(page.data.map((d) => d.id)).toEqual([first.id, second.id]);
      expect(page.data[0]).toMatchObject({
        receiver: { id: samer.id, email: samer.email, phone: samer.phone },
        provider: { id: reem.id, phone: '+962791234567' },
        booking: { status: 'DISPUTED', pricePoints: 100 },
        resolvedBy: null,
      });
      expect(page.data[0].events.map((e) => e.action)).toEqual([
        'CREATED',
        'ACCEPTED',
        'DELIVERED',
        'DISPUTED',
      ]);
      expect(
        (await admin.list({ status: 'RESOLVED', page: 1, pageSize: 20 })).meta
          .total,
      ).toBe(0);
      expect(
        (
          await appError(() =>
            admin.get('00000000-0000-4000-8000-000000000000'),
          )
        ).status,
      ).toBe(404);
    });
  });
});
