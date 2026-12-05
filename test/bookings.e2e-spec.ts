import { Test, type TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import type { MockInstance } from 'vitest';
import { BookingEvent } from '../src/bookings/booking-event.entity.js';
import { BookingNotifications } from '../src/bookings/booking-notifications.service.js';
import { BookingNotifier } from '../src/bookings/booking-notifier.service.js';
import { Booking } from '../src/bookings/booking.entity.js';
import { BookingsJobsService } from '../src/bookings/bookings-jobs.service.js';
import { BookingsModule } from '../src/bookings/bookings.module.js';
import { BookingsService } from '../src/bookings/bookings.service.js';
import { AppException } from '../src/common/app.exception.js';
import { MailTransport } from '../src/mail/mail.transport.js';
import { Service } from '../src/services/service.entity.js';
import type { User } from '../src/users/user.entity.js';
import { WalletHistoryService } from '../src/wallet/wallet-history.service.js';
import { WalletTransaction } from '../src/wallet/wallet-transaction.entity.js';
import { WalletModule } from '../src/wallet/wallet.module.js';
import type { NotificationType } from '../src/notifications/notification-types.js';
import { notificationRecipients } from './helpers/notifications.js';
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

const LANGUAGES = '5e0c7a10-0000-4000-8000-000000000001';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOTE = 'Free on weekday evenings, want IELTS speaking practice.';

/** Runs `fn` and returns the AppException's status and body (fails if it doesn't throw one). */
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

describe('Bookings (real database)', () => {
  let moduleRef: TestingModule;
  let dataSource: DataSource;
  let bookings: BookingsService;
  let jobs: BookingsJobsService;
  let history: WalletHistoryService;
  let sendBookingEmail: MockInstance<BookingNotifier['send']>;
  let recordBookingNotification: MockInstance<BookingNotifications['record']>;
  const mail = new MemoryMailTransport();

  /** Reem provides, Samer receives (the BOOKING-FLOW example people). */
  let reem: User;
  let samer: User;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [mailConfigModule(), testDatabaseModule(), BookingsModule, WalletModule],
    })
      .overrideProvider(MailTransport)
      .useValue(mail)
      .compile();
    dataSource = moduleRef.get(DataSource);
    bookings = moduleRef.get(BookingsService);
    jobs = moduleRef.get(BookingsJobsService);
    history = moduleRef.get(WalletHistoryService);
    sendBookingEmail = vi.spyOn(moduleRef.get(BookingNotifier), 'send');
    recordBookingNotification = vi.spyOn(moduleRef.get(BookingNotifications), 'record');
  });

  afterEach(async () => {
    // Booking jobs can return while reminder writes are still taking foreign-key locks.
    // Drain the real calls before the next test takes exclusive locks to truncate tables.
    const calls = [...sendBookingEmail.mock.results, ...recordBookingNotification.mock.results];
    await Promise.all(calls.flatMap((call) => call.type === 'return' ? [call.value] : []));
    sendBookingEmail.mockClear();
    recordBookingNotification.mockClear();
  });

  afterAll(() => moduleRef.close());

  beforeEach(async () => {
    await resetDatabase(dataSource);
    mail.clear();
    reem = await insertUser(dataSource, { fullName: 'Reem', phone: '+962791234567' });
    samer = await insertUser(dataSource, { fullName: 'Samer', pointsAvailable: 150 });
  });

  // --- helpers ---------------------------------------------------------------

  const makeService = async (
    provider: User,
    type: 'SESSION' | 'DELIVERABLE' = 'SESSION',
    overrides: Partial<Service> = {},
  ): Promise<Service> => {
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
        description: 'A service used by the bookings tests, long enough.',
        type,
        pricePoints: 100,
        suggestedPoints: 100,
        ...fields,
        ...overrides,
      }),
    );
  };
  const book = (receiver: User, service: Service) =>
    bookings.create(receiver.id, { serviceId: service.id, note: NOTE });
  const setBooking = (id: string, changes: Partial<Booking>) =>
    dataSource.getRepository(Booking).update({ id }, changes);
  const row = (id: string) => dataSource.getRepository(Booking).findOneByOrFail({ id });
  const walletRows = (userId: string) =>
    dataSource
      .getRepository(WalletTransaction)
      .find({ where: { userId }, order: { createdAt: 'ASC' } });
  const balance = async (user: User) => {
    const fresh = await reloadUser(dataSource, user.id);
    return [fresh.pointsAvailable, fresh.pointsHeld];
  };
  /** For tests that need more than one booking open at a time (Samer starts with 150). */
  const topUp = (user: User, points: number) =>
    dataSource.query(`UPDATE "users" SET "points_available" = $2 WHERE "id" = $1`, [user.id, points]);
  const subjects = (user: User) => mail.to(user.email).map((m) => m.subject);
  const expectRecipients = (type: NotificationType, bookingId: string, subject: string) =>
    vi.waitFor(async () => {
      const emailRecipients = mail.sent.filter((m) => m.subject === subject).map((m) => m.to).sort((a, b) => a.localeCompare(b));
      expect(emailRecipients).not.toHaveLength(0);
      expect(await notificationRecipients(dataSource, type, { bookingId })).toEqual(emailRecipients);
    });

  /** A booking moved along the happy path to `status`. */
  const bookingIn = async (
    status: 'PENDING' | 'ACCEPTED' | 'DELIVERED',
    type: 'SESSION' | 'DELIVERABLE' = 'SESSION',
  ) => {
    const service = await makeService(reem, type);
    const created = await book(samer, service);
    if (status !== 'PENDING') await bookings.accept(reem.id, created.id);
    if (status === 'DELIVERED') await bookings.deliver(reem.id, created.id, {});
    return created.id;
  };

  // --- create ----------------------------------------------------------------

  describe('create (9.3 #1, BOOKING-FLOW §8)', () => {
    it('holds the price, snapshots the service, writes CREATED and emails the provider', async () => {
      const service = await makeService(reem);

      const details = await book(samer, service);

      expect(details).toMatchObject({
        status: 'PENDING',
        myRole: 'RECEIVER',
        serviceId: service.id,
        serviceTitle: 'IELTS speaking practice',
        serviceType: 'SESSION',
        categoryId: LANGUAGES,
        durationMinutes: 60,
        deliveryDays: null,
        pricePoints: 100,
        note: NOTE,
        allowedActions: ['CANCEL'],
        disputeId: null,
        myReviewSubmitted: false,
        otherParty: { id: reem.id, fullName: 'Reem', phone: null, whatsappUrl: null },
        events: [{ action: 'CREATED', fromStatus: null, toStatus: 'PENDING', actorRole: 'RECEIVER' }],
      });
      const expiresIn = details.expiresAt!.getTime() - Date.now();
      expect(expiresIn).toBeGreaterThan(47 * HOUR);
      expect(expiresIn).toBeLessThanOrEqual(48 * HOUR);

      expect(await balance(samer)).toEqual([50, 100]);
      expect(await walletRows(samer.id)).toMatchObject([
        { type: 'BOOKING_HOLD', availableChange: -100, heldChange: 100, bookingId: details.id },
      ]);
      await vi.waitFor(() => expect(subjects(reem)).toEqual(['New booking request: IELTS speaking practice']));
      await expectRecipients('BOOKING_REQUESTED', details.id, 'New booking request: IELTS speaking practice');
    });

    it('keeps the snapshot when the service is edited later (SRV-04)', async () => {
      const service = await makeService(reem);
      const details = await book(samer, service);
      await dataSource.getRepository(Service).update({ id: service.id }, { title: 'Renamed', pricePoints: 120 });

      expect(await bookings.get(samer.id, details.id)).toMatchObject({
        serviceTitle: 'IELTS speaking practice',
        pricePoints: 100,
      });
    });

    it('422 INSUFFICIENT_POINTS with pointsNeeded, and nothing is saved', async () => {
      const service = await makeService(reem, 'SESSION', { pricePoints: 260 });

      expect(await appError(() => book(samer, service))).toMatchObject({
        status: 422,
        body: {
          code: 'INSUFFICIENT_POINTS',
          details: [{ field: 'pointsNeeded', value: 110 }],
        },
      });
      expect(await dataSource.getRepository(Booking).count()).toBe(0);
      expect(await balance(samer)).toEqual([150, 0]);
    });

    it('refuses own service, unavailable services, unknown ids and unverified members', async () => {
      const own = await makeService(samer);
      expect((await appError(() => book(samer, own))).body.code).toBe('CANNOT_BOOK_OWN_SERVICE');

      const paused = await makeService(reem, 'SESSION', { status: 'PAUSED' });
      expect((await appError(() => book(samer, paused))).body.code).toBe('SERVICE_NOT_AVAILABLE');

      const service = await makeService(reem);
      await dataSource.query(`UPDATE "users" SET "status" = 'SUSPENDED' WHERE "id" = $1`, [reem.id]);
      expect((await appError(() => book(samer, service))).body.code).toBe('SERVICE_NOT_AVAILABLE');

      expect(
        (await appError(() =>
          bookings.create(samer.id, { serviceId: '00000000-0000-4000-8000-000000000000', note: NOTE }),
        )).status,
      ).toBe(404);

      const noPhone = await insertUser(dataSource, { phone: null, pointsAvailable: 500 });
      const other = await makeService(samer);
      expect((await appError(() => book(noPhone, other))).body.code).toBe('PHONE_REQUIRED');
    });

    it('409 DUPLICATE_OPEN_BOOKING while one is open; a new one is fine after a cancel (BOOK-16)', async () => {
      const service = await makeService(reem);
      const first = await book(samer, service);

      expect(await appError(() => book(samer, service))).toMatchObject({
        status: 409,
        body: { code: 'DUPLICATE_OPEN_BOOKING' },
      });

      await bookings.cancel(samer.id, first.id, {});
      await expect(book(samer, service)).resolves.toMatchObject({ status: 'PENDING' });
    });

    it('the same booking sent 5 times at once: one booking, one hold', async () => {
      const service = await makeService(reem);

      const outcomes = await Promise.allSettled(Array.from({ length: 5 }, () => book(samer, service)));

      expect(outcomes.map(codeOf).sort()).toEqual([
        'DUPLICATE_OPEN_BOOKING',
        'DUPLICATE_OPEN_BOOKING',
        'DUPLICATE_OPEN_BOOKING',
        'DUPLICATE_OPEN_BOOKING',
        'OK',
      ]);
      expect(await balance(samer)).toEqual([50, 100]);
      expect(await walletRows(samer.id)).toHaveLength(1);
    });

    it('bookings that together cost more than the balance, at once: the balance never goes below 0', async () => {
      await dataSource.query(`UPDATE "users" SET "points_available" = 200 WHERE "id" = $1`, [samer.id]);
      const services = await Promise.all([makeService(reem), makeService(reem), makeService(reem)]);

      const outcomes = await Promise.allSettled(services.map((s) => book(samer, s)));

      expect(outcomes.map(codeOf).sort()).toEqual(['INSUFFICIENT_POINTS', 'OK', 'OK']);
      expect(await balance(samer)).toEqual([0, 200]);
    });
  });

  // --- actions ---------------------------------------------------------------

  describe('accept / decline (#2, #3)', () => {
    it('accept: phones become visible both ways; a deliverable gets its due date', async () => {
      const service = await makeService(reem, 'DELIVERABLE');
      const created = await book(samer, service);

      const asProvider = await bookings.accept(reem.id, created.id);

      expect(asProvider).toMatchObject({
        status: 'ACCEPTED',
        myRole: 'PROVIDER',
        allowedActions: ['CANCEL', 'DELIVER'],
        expiresAt: null,
        otherParty: { id: samer.id, phone: samer.phone, whatsappUrl: `https://wa.me/${samer.phone!.slice(1)}` },
      });
      expect(asProvider.dueAt!.getTime() - asProvider.acceptedAt!.getTime()).toBe(5 * DAY);
      expect((await bookings.get(samer.id, created.id)).otherParty).toMatchObject({
        phone: '+962791234567',
        whatsappUrl: 'https://wa.me/962791234567',
      });
      await vi.waitFor(() => expect(subjects(samer)).toContain('Your booking was accepted'));
      await expectRecipients('BOOKING_ACCEPTED', created.id, 'Your booking was accepted');
    });

    it('decline: full refund with the reason, and the receiver is told', async () => {
      const id = await bookingIn('PENDING');

      const declined = await bookings.decline(reem.id, id, { reason: 'Fully booked this month.' });

      expect(declined).toMatchObject({ status: 'DECLINED', declineReason: 'Fully booked this month.', allowedActions: [] });
      expect(await balance(samer)).toEqual([150, 0]);
      expect((await walletRows(samer.id)).map((r) => r.type)).toEqual(['BOOKING_HOLD', 'BOOKING_REFUND']);
      await vi.waitFor(() => expect(subjects(samer)).toContain('Your booking was declined'));
      await expectRecipients('BOOKING_DECLINED', id, 'Your booking was declined');
    });

    it('only the provider answers; strangers get 403, unknown ids 404', async () => {
      const id = await bookingIn('PENDING');
      const stranger = await insertUser(dataSource);

      expect((await appError(() => bookings.accept(samer.id, id))).body.code).toBe('INVALID_STATE_TRANSITION');
      expect((await appError(() => bookings.accept(stranger.id, id))).status).toBe(403);
      expect((await appError(() => bookings.get(stranger.id, id))).status).toBe(403);
      expect((await appError(() => bookings.accept(reem.id, '00000000-0000-4000-8000-000000000000'))).status).toBe(404);
      expect((await appError(() => bookings.get(reem.id, 'not-a-uuid'))).status).toBe(404);
    });
  });

  describe('cancel (#4, #6, #7, rules 9.4)', () => {
    it('receiver cancels a pending booking; the provider must decline instead', async () => {
      const id = await bookingIn('PENDING');
      expect((await appError(() => bookings.cancel(reem.id, id, {}))).body.code).toBe('INVALID_STATE_TRANSITION');

      const cancelled = await bookings.cancel(samer.id, id, { reason: 'Changed my mind' });

      expect(cancelled).toMatchObject({ status: 'CANCELLED', cancelledBy: 'RECEIVER', cancelReason: 'Changed my mind' });
      expect(await balance(samer)).toEqual([150, 0]);
      await vi.waitFor(() => expect(subjects(reem)).toContain('Booking cancelled'));
      await expectRecipients('BOOKING_CANCELLED', id, 'Booking cancelled');
    });

    it('provider cancels an accepted booking any time, with a full refund', async () => {
      const id = await bookingIn('ACCEPTED');
      await setBooking(id, { scheduledAt: new Date(Date.now() - HOUR) });

      expect(await bookings.cancel(reem.id, id, {})).toMatchObject({ status: 'CANCELLED', cancelledBy: 'PROVIDER' });
      expect(await balance(samer)).toEqual([150, 0]);
      await vi.waitFor(() => expect(subjects(samer)).toContain('Booking cancelled'));
      await expectRecipients('BOOKING_CANCELLED', id, 'Booking cancelled');
    });

    it('session: receiver can cancel before the agreed date, not after it', async () => {
      const before = await bookingIn('ACCEPTED');
      await bookings.schedule(reem.id, before, { scheduledAt: new Date(Date.now() + DAY) });
      await expect(bookings.cancel(samer.id, before, {})).resolves.toMatchObject({ status: 'CANCELLED' });

      const after = await bookingIn('ACCEPTED');
      await setBooking(after, { scheduledAt: new Date(Date.now() - HOUR) });
      expect((await appError(() => bookings.cancel(samer.id, after, {}))).body.code).toBe('INVALID_STATE_TRANSITION');
    });

    it('deliverable: within 24h or after the due date, never once delivered', async () => {
      const working = await bookingIn('ACCEPTED', 'DELIVERABLE');
      await setBooking(working, { acceptedAt: new Date(Date.now() - 25 * HOUR) });
      expect((await appError(() => bookings.cancel(samer.id, working, {}))).body.code).toBe('INVALID_STATE_TRANSITION');

      await setBooking(working, { dueAt: new Date(Date.now() - HOUR) });
      await expect(bookings.cancel(samer.id, working, {})).resolves.toMatchObject({ status: 'CANCELLED' });

      const redo = await bookingIn('DELIVERED', 'DELIVERABLE');
      await bookings.requestChanges(samer.id, redo, { note: 'Please make the blue darker.' });
      await setBooking(redo, { dueAt: new Date(Date.now() - HOUR) });
      expect((await appError(() => bookings.cancel(samer.id, redo, {}))).body.code).toBe('INVALID_STATE_TRANSITION');
    });
  });

  describe('schedule, deliver, request changes, confirm', () => {
    it('schedule: sessions only, records SCHEDULE_SET with the date, re-arms the reminder', async () => {
      await topUp(samer, 250);
      const session = await bookingIn('ACCEPTED');
      await setBooking(session, { reminderSentAt: new Date() });
      const when = new Date(Date.now() + 2 * DAY);

      const details = await bookings.schedule(reem.id, session, { scheduledAt: when });

      expect(details).toMatchObject({ scheduledAt: when, status: 'ACCEPTED' });
      expect(details.events.at(-1)).toMatchObject({
        action: 'SCHEDULE_SET',
        fromStatus: 'ACCEPTED',
        toStatus: 'ACCEPTED',
        note: when.toISOString(),
      });
      expect((await row(session)).reminderSentAt).toBeNull();

      const deliverable = await bookingIn('ACCEPTED', 'DELIVERABLE');
      expect((await appError(() => bookings.schedule(reem.id, deliverable, { scheduledAt: when }))).status).toBe(409);
    });

    it('deliver: a session waits for its agreed date; the body can be empty (v1.3)', async () => {
      const id = await bookingIn('ACCEPTED');
      await bookings.schedule(reem.id, id, { scheduledAt: new Date(Date.now() + DAY) });
      expect((await appError(() => bookings.deliver(reem.id, id, {}))).status).toBe(409);

      await setBooking(id, { scheduledAt: new Date(Date.now() - HOUR) });
      const delivered = await bookings.deliver(reem.id, id, {});

      expect(delivered).toMatchObject({ status: 'DELIVERED', deliveryNote: null, deliveryLinks: [] });
      const timer = delivered.autoCompleteAt!.getTime() - delivered.deliveredAt!.getTime();
      expect(timer).toBe(72 * HOUR);
      expect((await bookings.get(samer.id, id)).allowedActions).toEqual(['CONFIRM', 'DISPUTE']);
      await vi.waitFor(() => expect(subjects(samer)).toContain('Delivered: IELTS speaking practice'));
      await expectRecipients('BOOKING_DELIVERED', id, 'Delivered: IELTS speaking practice');
    });

    it('deliver: keeps the optional note and links', async () => {
      const id = await bookingIn('ACCEPTED', 'DELIVERABLE');

      expect(
        await bookings.deliver(reem.id, id, { note: 'Sent on WhatsApp.', links: ['https://drive.example.com/x'] }),
      ).toMatchObject({ deliveryNote: 'Sent on WhatsApp.', deliveryLinks: ['https://drive.example.com/x'] });
    });

    it('request changes: back to ACCEPTED, timer stopped, new due date, up to 2 times (BOOK-13)', async () => {
      await topUp(samer, 250);
      const id = await bookingIn('DELIVERED', 'DELIVERABLE');

      const changed = await bookings.requestChanges(samer.id, id, { note: 'Please make the blue darker.' });

      expect(changed).toMatchObject({
        status: 'ACCEPTED',
        changeRequestsCount: 1,
        lastChangeRequestNote: 'Please make the blue darker.',
        autoCompleteAt: null,
      });
      expect((await row(id)).autoCompleteAt).toBeNull();
      const dueIn = changed.dueAt!.getTime() - Date.now();
      expect(dueIn).toBeGreaterThan(3 * DAY - HOUR);
      expect(dueIn).toBeLessThanOrEqual(3 * DAY);
      await vi.waitFor(() => expect(subjects(reem)).toContain('Changes requested: Logo design'));
      await expectRecipients('BOOKING_CHANGES_REQUESTED', id, 'Changes requested: Logo design');

      await bookings.deliver(reem.id, id, {});
      await setBooking(id, { changeRequestsCount: 2 });
      expect(await appError(() => bookings.requestChanges(samer.id, id, { note: 'One more change please.' }))).toMatchObject({
        status: 422,
        body: { code: 'LIMIT_REACHED' },
      });

      const session = await bookingIn('DELIVERED');
      expect((await appError(() => bookings.requestChanges(samer.id, session, { note: 'Not for sessions.' }))).status).toBe(409);
    });

    it('confirm: pays the provider, counts the completion, emails both (#9, SRV-09)', async () => {
      const id = await bookingIn('DELIVERED');
      const serviceId = (await row(id)).serviceId;

      const done = await bookings.confirm(samer.id, id);

      expect(done).toMatchObject({ status: 'COMPLETED', allowedActions: ['REVIEW'], myReviewSubmitted: false, otherParty: { phone: null } });
      expect(done.events.map((e) => e.action)).toEqual(['CREATED', 'ACCEPTED', 'DELIVERED', 'CONFIRMED']);
      expect(await balance(samer)).toEqual([50, 0]);
      expect(await balance(reem)).toEqual([100, 0]);
      expect((await walletRows(samer.id)).map((r) => r.type)).toEqual(['BOOKING_HOLD', 'BOOKING_PAYMENT']);
      expect(await walletRows(reem.id)).toMatchObject([{ type: 'BOOKING_EARNING', availableChange: 100, bookingId: id }]);
      expect((await dataSource.getRepository(Service).findOneByOrFail({ id: serviceId })).completedCount).toBe(1);
      expect((await reloadUser(dataSource, reem.id)).completedBookingsCount).toBe(1);
      expect((await reloadUser(dataSource, samer.id)).completedBookingsCount).toBe(0);
      await vi.waitFor(() => {
        expect(subjects(samer)).toContain('Booking completed: IELTS speaking practice');
        expect(subjects(reem)).toContain('Booking completed: IELTS speaking practice');
      });
      await expectRecipients('BOOKING_COMPLETED', id, 'Booking completed: IELTS speaking practice');
    });
  });

  describe('concurrency on actions', () => {
    it('confirm sent 3 times at once: one payment, the others 409', async () => {
      const id = await bookingIn('DELIVERED');

      const outcomes = await Promise.allSettled([1, 2, 3].map(() => bookings.confirm(samer.id, id)));

      expect(outcomes.map(codeOf).sort()).toEqual(['INVALID_STATE_TRANSITION', 'INVALID_STATE_TRANSITION', 'OK']);
      expect(await balance(reem)).toEqual([100, 0]);
      expect(await walletRows(reem.id)).toHaveLength(1);
    });

    it('decline and cancel at once: exactly one wins and the points come back once', async () => {
      const id = await bookingIn('PENDING');

      const outcomes = await Promise.allSettled([
        bookings.decline(reem.id, id, {}),
        bookings.cancel(samer.id, id, {}),
      ]);

      expect(outcomes.map(codeOf).sort()).toEqual(['INVALID_STATE_TRANSITION', 'OK']);
      expect(await balance(samer)).toEqual([150, 0]);
      expect((await walletRows(samer.id)).map((r) => r.type)).toEqual(['BOOKING_HOLD', 'BOOKING_REFUND']);
    });

    it('two bookings between the same members in opposite roles complete at once without a deadlock', async () => {
      await dataSource.query(`UPDATE "users" SET "points_available" = 150 WHERE "id" = $1`, [reem.id]);
      const reemService = await makeService(reem);
      const samerService = await makeService(samer);
      const a = await book(samer, reemService);
      const b = await book(reem, samerService);
      for (const [provider, id] of [[reem, a.id], [samer, b.id]] as const) {
        await bookings.accept(provider.id, id);
        await bookings.deliver(provider.id, id, {});
      }

      await Promise.all([bookings.confirm(samer.id, a.id), bookings.confirm(reem.id, b.id)]);

      expect(await balance(samer)).toEqual([150, 0]);
      expect(await balance(reem)).toEqual([150, 0]);
    });
  });

  // --- jobs ------------------------------------------------------------------

  describe('scheduled jobs (9.9)', () => {
    it('expire: an overdue PENDING booking is cancelled by the system with a refund; others are left alone', async () => {
      await topUp(samer, 250);
      const overdue = await bookingIn('PENDING');
      const fresh = await bookingIn('PENDING', 'DELIVERABLE');
      await setBooking(overdue, { expiresAt: new Date(Date.now() - 1000) });

      expect(await jobs.expireDue()).toBe(1);

      expect(await bookings.get(samer.id, overdue)).toMatchObject({
        status: 'CANCELLED',
        cancelledBy: 'SYSTEM',
        cancelReason: 'EXPIRED',
        events: [{ action: 'CREATED' }, { action: 'EXPIRED', actorRole: 'SYSTEM', actor: null }],
      });
      expect((await row(fresh)).status).toBe('PENDING');
      expect(await balance(samer)).toEqual([150, 100]); // one refunded, one still held
      await vi.waitFor(() => expect(subjects(samer)).toContain('Booking cancelled'));
      expect(await jobs.expireDue()).toBe(0);
      await expectRecipients('BOOKING_EXPIRED', overdue, 'Booking cancelled');
    });

    it('auto-complete: an overdue DELIVERED booking is completed and paid once', async () => {
      const id = await bookingIn('DELIVERED');
      await setBooking(id, { autoCompleteAt: new Date(Date.now() - 1000) });

      expect(await jobs.autoCompleteDue()).toBe(1);
      expect(await jobs.autoCompleteDue()).toBe(0);

      expect((await bookings.get(reem.id, id)).events.at(-1)).toMatchObject({ action: 'AUTO_COMPLETED', actorRole: 'SYSTEM' });
      await expectRecipients('BOOKING_COMPLETED', id, 'Booking completed: IELTS speaking practice');
      expect(await balance(reem)).toEqual([100, 0]);
      expect((await reloadUser(dataSource, reem.id)).completedBookingsCount).toBe(1);
    });

    it('re-checks the status: a booking already changed is never touched', async () => {
      const id = await bookingIn('DELIVERED');
      await bookings.confirm(samer.id, id);
      await setBooking(id, { autoCompleteAt: new Date(Date.now() - 1000) });

      expect(await jobs.autoCompleteDue()).toBe(0);
      expect(await walletRows(reem.id)).toHaveLength(1);
    });

    it('auto-complete racing a receiver confirm: the points move once', async () => {
      const id = await bookingIn('DELIVERED');
      await setBooking(id, { autoCompleteAt: new Date(Date.now() - 1000) });

      await Promise.allSettled([jobs.autoCompleteDue(), bookings.confirm(samer.id, id)]);

      expect((await row(id)).status).toBe('COMPLETED');
      expect(await balance(reem)).toEqual([100, 0]);
      expect(await walletRows(reem.id)).toHaveLength(1);
      expect((await reloadUser(dataSource, reem.id)).completedBookingsCount).toBe(1);
    });

    it('reminder: emails both sides once, within 24h of the agreed date, and again after a new date', async () => {
      await topUp(samer, 250);
      const soon = await bookingIn('ACCEPTED');
      await bookings.schedule(reem.id, soon, { scheduledAt: new Date(Date.now() + 23 * HOUR) });
      const later = await bookingIn('ACCEPTED');
      await bookings.schedule(reem.id, later, { scheduledAt: new Date(Date.now() + 30 * HOUR) });
      mail.clear();

      expect(await jobs.sendReminders()).toBe(1);
      expect(await jobs.sendReminders()).toBe(0);
      // Only the reminders: a "scheduled" email sent in the background can land after the clear.
      const reminders = (user: User) => subjects(user).filter((s) => s.startsWith('Reminder:'));
      await vi.waitFor(() => {
        expect(reminders(samer)).toEqual(['Reminder: "IELTS speaking practice" session']);
        expect(reminders(reem)).toEqual(['Reminder: "IELTS speaking practice" session']);
      });
      await expectRecipients('SESSION_REMINDER', soon, 'Reminder: "IELTS speaking practice" session');

      await bookings.schedule(reem.id, soon, { scheduledAt: new Date(Date.now() + 20 * HOUR) });
      expect(await jobs.sendReminders()).toBe(1);
      await vi.waitFor(() => {
        expect(reminders(samer)).toHaveLength(2);
        expect(reminders(reem)).toHaveLength(2);
      });
      await expectRecipients('SESSION_REMINDER', soon, 'Reminder: "IELTS speaking practice" session');
      expect(await notificationRecipients(dataSource, 'SESSION_REMINDER', { bookingId: later })).toEqual([]);
    });
  });

  // --- reads -----------------------------------------------------------------

  describe('lists and wallet', () => {
    it('lists my bookings per side and status, newest first (BOOK-17)', async () => {
      const asReceiver = await bookingIn('PENDING');
      const samerService = await makeService(samer);
      await dataSource.query(`UPDATE "users" SET "points_available" = 100 WHERE "id" = $1`, [reem.id]);
      const asProvider = (await book(reem, samerService)).id;

      const all = await bookings.list(samer.id, { page: 1, pageSize: 20 });
      expect(all.data.map((b) => [b.id, b.myRole])).toEqual([
        [asProvider, 'PROVIDER'],
        [asReceiver, 'RECEIVER'],
      ]);
      expect(all.data[0].otherParty).not.toHaveProperty('phone');

      expect((await bookings.list(samer.id, { page: 1, pageSize: 20, role: 'receiver' })).data.map((b) => b.id)).toEqual([
        asReceiver,
      ]);
      expect((await bookings.list(samer.id, { page: 1, pageSize: 20, status: 'ACCEPTED' })).meta.total).toBe(0);
    });

    it('wallet: balance and history, newest first, filtered by type (SRS 12.5)', async () => {
      const id = await bookingIn('PENDING');
      await bookings.cancel(samer.id, id, {});

      expect(await history.balance(samer.id)).toEqual({ pointsAvailable: 150, pointsHeld: 0 });
      const page = await history.transactions(samer.id, { page: 1, pageSize: 20 });
      expect(page.meta.total).toBe(2);
      expect(page.data.map((t) => t.type)).toEqual(['BOOKING_REFUND', 'BOOKING_HOLD']);
      expect(page.data[0]).toMatchObject({ availableAfter: 150, heldAfter: 0, bookingId: id, paymentId: null });
      expect(page.data[0]).not.toHaveProperty('createdBy');

      const holds = await history.transactions(samer.id, { page: 1, pageSize: 20, type: 'BOOKING_HOLD' });
      expect(holds.data.map((t) => t.type)).toEqual(['BOOKING_HOLD']);
    });

    it('booking_events rows keep the history (BOOK-15)', async () => {
      const id = await bookingIn('DELIVERED', 'DELIVERABLE');

      const events = await dataSource
        .getRepository(BookingEvent)
        .find({ where: { bookingId: id }, order: { createdAt: 'ASC' } });
      expect(events.map((e) => [e.action, e.fromStatus, e.toStatus, e.actorRole])).toEqual([
        ['CREATED', null, 'PENDING', 'RECEIVER'],
        ['ACCEPTED', 'PENDING', 'ACCEPTED', 'PROVIDER'],
        ['DELIVERED', 'ACCEPTED', 'DELIVERED', 'PROVIDER'],
      ]);
    });
  });
});
