import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, In, QueryFailedError, type EntityManager } from 'typeorm';
import { z } from 'zod';
import { AppException } from '../common/app.exception.js';
import { pageOf, skipTake, type Page } from '../common/pagination.js';
import { ServicesService } from '../services/services.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { User } from '../users/user.entity.js';
import { assertVerifiedMember } from '../users/verified-member.js';
import { Dispute } from '../disputes/dispute.entity.js';
import { Review } from '../reviews/review.entity.js';
import { BookingEvent } from './booking-event.entity.js';
import { Booking } from './booking.entity.js';
import { BookingNotifications } from './booking-notifications.service.js';
import { bookingForParticipant } from './booking-access.js';
import {
  BookingNotifier,
  type BookingNotice,
} from './booking-notifier.service.js';
import {
  canAnswer,
  canCancel,
  canConfirm,
  canDeliver,
  canRequestChangesInState,
  canSetSchedule,
  changeRequestsLeft,
  type RuleSettings,
} from './booking-rules.js';
import { BookingTransitions } from './booking-transitions.service.js';
import {
  BOOKING_SETTINGS,
  BOOKING_STATUSES,
  OPEN_BOOKING_STATUSES,
  SUSPENSION_CANCEL_REASON,
  type BookingRole,
  type BookingStatus,
} from './bookings.constants.js';
import {
  roleOf,
  toAdminBookingDetails,
  toAdminBookingListItem,
  toBookingDetails,
  toBookingListItem,
  type AdminBookingDetailsResponse,
  type AdminBookingListItemResponse,
  type BookingDetailsResponse,
  type BookingListItemResponse,
  type BookingWithSides,
} from './bookings.responses.js';
import type {
  AdminBookingsQuery,
  CancelBookingInput,
  CreateBookingInput,
  DeclineBookingInput,
  DeliverBookingInput,
  ListBookingsQuery,
  RequestChangesInput,
  ScheduleBookingInput,
} from './bookings.schemas.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** What an action hands back from its transaction: the email to send after commit, if any. */
type ActionResult = BookingNotice | null;

interface ActionContext {
  manager: EntityManager;
  booking: Booking;
  role: BookingRole;
  userId: string;
  now: Date;
  rules: RuleSettings;
}

/**
 * Bookings (SRS 9): create, my bookings, details and the member actions.
 * Every action locks the booking row, re-checks the side and the status, and
 * saves the status, the points and the history in one transaction; its email
 * goes after commit. The scheduled jobs are BookingsJobsService.
 */
@Injectable()
export class BookingsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly services: ServicesService,
    private readonly settings: SettingsService,
    private readonly transitions: BookingTransitions,
    private readonly notifier: BookingNotifier,
    private readonly notifications: BookingNotifications,
  ) {}

  /** POST /bookings (9.3 #1, BOOKING-FLOW §8.1 order). */
  async create(
    userId: string,
    input: CreateBookingInput,
  ): Promise<BookingDetailsResponse> {
    const service = await this.services.findForBooking(input.serviceId);
    if (!service) throw notFound();
    if (service.providerId === userId) {
      throw new AppException(
        422,
        'CANNOT_BOOK_OWN_SERVICE',
        'You cannot book your own service',
      );
    }
    if (service.status !== 'ACTIVE' || service.provider.status !== 'ACTIVE') {
      throw new AppException(
        422,
        'SERVICE_NOT_AVAILABLE',
        'This service is not available now',
      );
    }
    const expiryHours = await this.settings.getNumber(
      BOOKING_SETTINGS.pendingExpiryHours,
    );

    const bookingId = await this.dataSource.transaction(async (manager) => {
      // Locking the receiver makes their concurrent bookings run one at a time.
      const receiver = await manager.getRepository(User).findOne({
        where: { id: userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!receiver) {
        throw new AppException(401, 'UNAUTHENTICATED', 'Login required');
      }
      assertVerifiedMember(receiver);

      const open = await manager.getRepository(Booking).exists({
        where: {
          serviceId: service.id,
          receiverId: userId,
          status: In([...OPEN_BOOKING_STATUSES]),
        },
      });
      if (open) throw duplicateOpenBooking();

      const booking = manager.getRepository(Booking).create({
        serviceId: service.id,
        receiverId: userId,
        providerId: service.providerId,
        categoryId: service.categoryId,
        serviceTitle: service.title,
        serviceType: service.type,
        durationMinutes: service.durationMinutes,
        deliveryDays: service.deliveryDays,
        pricePoints: service.pricePoints,
        note: input.note,
        status: 'PENDING',
        expiresAt: new Date(Date.now() + expiryHours * HOUR_MS),
      });
      try {
        await manager.getRepository(Booking).insert(booking);
      } catch (error) {
        // The partial unique index (BOOK-16) is the last line against a race.
        if (isUniqueViolation(error, 'uq_bookings_open_per_service')) {
          throw duplicateOpenBooking();
        }
        throw error;
      }
      await this.transitions.hold(manager, booking);
      await manager.insert(BookingEvent, {
        bookingId: booking.id,
        action: 'CREATED',
        fromStatus: null,
        toStatus: 'PENDING',
        actorId: userId,
        actorRole: 'RECEIVER',
      });
      await this.notifications.record(manager, booking.id, 'REQUESTED');
      return booking.id;
    });

    void this.notifier.send(bookingId, 'REQUESTED');
    return this.details(bookingId, userId);
  }

  /** GET /bookings (BOOK-17): newest first. */
  async list(
    userId: string,
    query: ListBookingsQuery,
  ): Promise<Page<BookingListItemResponse>> {
    const status = query.status ? { status: query.status } : {};
    const where = [];
    if (query.role !== 'provider')
      where.push({ receiverId: userId, ...status });
    if (query.role !== 'receiver')
      where.push({ providerId: userId, ...status });

    const [rows, total] = await this.dataSource
      .getRepository(Booking)
      .findAndCount({
        where,
        relations: { receiver: true, provider: true },
        order: { createdAt: 'DESC', id: 'DESC' },
        ...skipTake(query),
      });
    return pageOf(
      (rows as BookingWithSides[]).map((b) =>
        toBookingListItem(b, roleOf(b, userId)!),
      ),
      total,
      query,
    );
  }

  /** GET /bookings/{id}: either side only. */
  async get(
    userId: string,
    bookingId: string,
  ): Promise<BookingDetailsResponse> {
    return this.details(bookingId, userId);
  }

  /** #2 */
  accept(userId: string, bookingId: string): Promise<BookingDetailsResponse> {
    return this.act(userId, bookingId, async (ctx) => {
      if (!canAnswer(ctx.booking, ctx.role)) throw invalidTransition();
      const dueAt =
        ctx.booking.serviceType === 'DELIVERABLE'
          ? new Date(ctx.now.getTime() + ctx.booking.deliveryDays! * DAY_MS)
          : null;
      await this.transitions.move(
        ctx.manager,
        ctx.booking,
        'ACCEPTED',
        { acceptedAt: ctx.now, dueAt },
        { action: 'ACCEPTED', actorId: ctx.userId, actorRole: 'PROVIDER' },
      );
      return 'ACCEPTED';
    });
  }

  /** #3 */
  decline(
    userId: string,
    bookingId: string,
    input: DeclineBookingInput,
  ): Promise<BookingDetailsResponse> {
    return this.act(userId, bookingId, async (ctx) => {
      if (!canAnswer(ctx.booking, ctx.role)) throw invalidTransition();
      const reason = input.reason || null;
      await this.transitions.move(
        ctx.manager,
        ctx.booking,
        'DECLINED',
        { declineReason: reason },
        {
          action: 'DECLINED',
          actorId: ctx.userId,
          actorRole: 'PROVIDER',
          note: reason,
        },
      );
      await this.transitions.refund(ctx.manager, ctx.booking);
      return 'DECLINED';
    });
  }

  /** #4, #6, #7 and the 9.4 rules. */
  cancel(
    userId: string,
    bookingId: string,
    input: CancelBookingInput,
  ): Promise<BookingDetailsResponse> {
    return this.act(userId, bookingId, async (ctx) => {
      if (!canCancel(ctx.booking, ctx.role, ctx.now, ctx.rules)) {
        throw invalidTransition();
      }
      const reason = input.reason || null;
      await this.transitions.move(
        ctx.manager,
        ctx.booking,
        'CANCELLED',
        { cancelledBy: ctx.role, cancelReason: reason, cancelledAt: ctx.now },
        {
          action: 'CANCELLED',
          actorId: ctx.userId,
          actorRole: ctx.role,
          note: reason,
        },
      );
      await this.transitions.refund(ctx.manager, ctx.booking);
      return 'CANCELLED';
    });
  }

  /** BOOK-07. A new date also re-arms the 24h reminder. */
  schedule(
    userId: string,
    bookingId: string,
    input: ScheduleBookingInput,
  ): Promise<BookingDetailsResponse> {
    return this.act(userId, bookingId, async (ctx) => {
      if (!canSetSchedule(ctx.booking, ctx.role)) throw invalidTransition();
      await this.transitions.move(
        ctx.manager,
        ctx.booking,
        'ACCEPTED',
        { scheduledAt: input.scheduledAt, reminderSentAt: null },
        {
          action: 'SCHEDULE_SET',
          actorId: ctx.userId,
          actorRole: 'PROVIDER',
          note: input.scheduledAt.toISOString(),
        },
      );
      return null;
    });
  }

  /** #8. Note and links are optional for both types (v1.3). */
  deliver(
    userId: string,
    bookingId: string,
    input: DeliverBookingInput,
  ): Promise<BookingDetailsResponse> {
    return this.act(userId, bookingId, async (ctx) => {
      if (!canDeliver(ctx.booking, ctx.role, ctx.now))
        throw invalidTransition();
      const hours = await this.settings.getNumber(
        BOOKING_SETTINGS.autoCompleteHours,
        ctx.manager,
      );
      const note = input.note || null;
      await this.transitions.move(
        ctx.manager,
        ctx.booking,
        'DELIVERED',
        {
          deliveredAt: ctx.now,
          autoCompleteAt: new Date(ctx.now.getTime() + hours * HOUR_MS),
          deliveryNote: note,
          deliveryLinks: input.links ?? [],
        },
        {
          action: 'DELIVERED',
          actorId: ctx.userId,
          actorRole: 'PROVIDER',
          note,
        },
      );
      return 'DELIVERED';
    });
  }

  /** #11: deliverables only, up to `booking.max_change_requests` times. */
  requestChanges(
    userId: string,
    bookingId: string,
    input: RequestChangesInput,
  ): Promise<BookingDetailsResponse> {
    return this.act(userId, bookingId, async (ctx) => {
      if (!canRequestChangesInState(ctx.booking, ctx.role)) {
        throw invalidTransition();
      }
      if (!changeRequestsLeft(ctx.booking, ctx.rules)) {
        throw new AppException(
          422,
          'LIMIT_REACHED',
          `You can request changes at most ${ctx.rules.maxChangeRequests} times`,
        );
      }
      const days = await this.settings.getNumber(
        BOOKING_SETTINGS.changeRedeliveryDays,
        ctx.manager,
      );
      await this.transitions.move(
        ctx.manager,
        ctx.booking,
        'ACCEPTED',
        {
          changeRequestsCount: ctx.booking.changeRequestsCount + 1,
          lastChangeRequestNote: input.note,
          autoCompleteAt: null, // the timer stops
          dueAt: new Date(ctx.now.getTime() + days * DAY_MS),
        },
        {
          action: 'CHANGES_REQUESTED',
          actorId: ctx.userId,
          actorRole: 'RECEIVER',
          note: input.note,
        },
      );
      return 'CHANGES_REQUESTED';
    });
  }

  /** #9 */
  confirm(userId: string, bookingId: string): Promise<BookingDetailsResponse> {
    return this.act(userId, bookingId, async (ctx) => {
      if (!canConfirm(ctx.booking, ctx.role)) throw invalidTransition();
      await this.transitions.move(
        ctx.manager,
        ctx.booking,
        'COMPLETED',
        { completedAt: ctx.now },
        { action: 'CONFIRMED', actorId: ctx.userId, actorRole: 'RECEIVER' },
      );
      await this.transitions.complete(ctx.manager, ctx.booking);
      return 'COMPLETED';
    });
  }

  /** Loads both sides. Member callers pass their ID to scope the lookup to their bookings. */
  findWithSides(
    bookingId: string,
    participantId?: string,
  ): Promise<BookingWithSides | null> {
    if (!z.uuid().safeParse(bookingId).success) return Promise.resolve(null);
    return this.dataSource.getRepository(Booking).findOne({
      where: participantId === undefined
        ? { id: bookingId }
        : bookingForParticipant(bookingId, participantId),
      relations: { receiver: true, provider: true },
    }) as Promise<BookingWithSides | null>;
  }

  /**
   * SRS 9.5, FLOWS 18: a member is suspended, so every PENDING booking where
   * they are the receiver or the provider is CANCELLED with a full refund to
   * the receiver. Runs in the caller's transaction (the suspension), each
   * booking locked in id order. `cancelled_by` is SYSTEM (the contract's
   * CancelledBy has no ADMIN); the history row names the admin. Returns the
   * cancelled ids; the caller emails the other sides after commit
   * (`notifySuspensionCancels`). ACCEPTED / DELIVERED / DISPUTED bookings are
   * left to the admin.
   */
  async cancelPendingForSuspension(
    manager: EntityManager,
    userId: string,
    adminId: string,
  ): Promise<string[]> {
    const bookings = await manager.getRepository(Booking).find({
      where: [
        { receiverId: userId, status: 'PENDING' },
        { providerId: userId, status: 'PENDING' },
      ],
      order: { id: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
    const now = new Date();
    for (const booking of bookings) {
      await this.transitions.move(
        manager,
        booking,
        'CANCELLED',
        {
          cancelledBy: 'SYSTEM',
          cancelReason: SUSPENSION_CANCEL_REASON,
          cancelledAt: now,
        },
        {
          action: 'CANCELLED',
          actorId: adminId,
          actorRole: 'ADMIN',
          note: SUSPENSION_CANCEL_REASON,
        },
      );
      await this.transitions.refund(manager, booking);
      await this.notifications.suspension(manager, booking, userId);
    }
    return bookings.map((b) => b.id);
  }

  /** After the suspension commits: one email to the other side of each cancelled booking. */
  notifySuspensionCancels(bookingIds: string[], suspendedUserId: string): void {
    for (const id of bookingIds) {
      void this.notifier.sendSuspensionCancel(id, suspendedUserId);
    }
  }

  // --- admin (ADM-09, ADM-01): read-only ---------------------------------

  /** GET /admin/bookings: newest first; `userId` matches either side. */
  async adminList(
    query: AdminBookingsQuery,
  ): Promise<Page<AdminBookingListItemResponse>> {
    const filters = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.serviceId ? { serviceId: query.serviceId } : {}),
    };
    const where = query.userId
      ? [
          { receiverId: query.userId, ...filters },
          { providerId: query.userId, ...filters },
        ]
      : filters;
    const [rows, total] = await this.dataSource
      .getRepository(Booking)
      .findAndCount({
        where,
        relations: { receiver: true, provider: true },
        order: { createdAt: 'DESC', id: 'DESC' },
        ...skipTake(query),
      });
    return pageOf(
      (rows as BookingWithSides[]).map(toAdminBookingListItem),
      total,
      query,
    );
  }

  /**
   * GET /admin/bookings/{id}: the booking, both sides with contacts, its
   * dispute id (read-only exception 1) and the history with each actor.
   */
  async adminDetails(bookingId: string): Promise<AdminBookingDetailsResponse> {
    assertUuid(bookingId);
    const [booking, events, dispute] = await Promise.all([
      this.findWithSides(bookingId),
      this.history([bookingId]),
      this.dataSource.getRepository(Dispute).findOne({
        select: { id: true },
        where: { bookingId },
      }),
    ]);
    if (!booking) throw notFound();
    return toAdminBookingDetails(booking, events, dispute?.id ?? null);
  }

  /** Dashboard `bookingsByStatus`: every status, 0 when there are none (ADM-01). */
  async countByStatus(): Promise<Record<BookingStatus, number>> {
    const rows = (await this.dataSource.query(
      `SELECT "status", count(*)::int AS "count" FROM "bookings" GROUP BY "status"`,
    )) as Array<{ status: BookingStatus; count: number }>;
    const counts = Object.fromEntries(
      BOOKING_STATUSES.map((status) => [status, 0]),
    ) as Record<BookingStatus, number>;
    for (const row of rows) counts[row.status] = row.count;
    return counts;
  }

  /** Count all new bookings and distinct participants on either side at each cutoff. */
  async countCreationWindows(
    anchors: readonly Date[],
    ends: readonly string[],
  ): Promise<Array<{ newBookings: number; activeMembers: number }>> {
    return this.dataSource.query(
      `WITH cutoffs AS (
         SELECT * FROM unnest($1::timestamptz[], $2::timestamptz[])
           WITH ORDINALITY AS point(anchor, ends_at, ordinal)
       ), recent_bookings AS MATERIALIZED (
         SELECT id, receiver_id, provider_id, created_at FROM bookings
         WHERE created_at >= (SELECT min(anchor) FROM cutoffs) - interval '720 hours'
           AND created_at < (SELECT max(ends_at) FROM cutoffs)
       )
       SELECT count(DISTINCT b.id) FILTER (
                WHERE b.created_at >= point.anchor - interval '168 hours'
              )::int AS "newBookings",
              count(DISTINCT participant.id)::int AS "activeMembers"
       FROM cutoffs point
       LEFT JOIN recent_bookings b ON b.created_at >= point.anchor - interval '720 hours'
                                  AND b.created_at < point.ends_at
       CROSS JOIN LATERAL (VALUES (b.receiver_id), (b.provider_id)) AS participant(id)
       GROUP BY point.ordinal
       ORDER BY point.ordinal`,
      [anchors, ends],
    );
  }

  /** Each event's status applies until the next event for that booking. */
  async terminalCountsAt(
    ends: readonly string[],
  ): Promise<
    Array<Pick<
      Record<BookingStatus, number>,
      'COMPLETED' | 'CANCELLED' | 'RESOLVED'
    > | null>
  > {
    const rows = await this.dataSource.query<
      Array<{
        COMPLETED: number;
        CANCELLED: number;
        RESOLVED: number;
        reliable: boolean;
      }>
    >(
      `WITH cutoffs AS (
         SELECT * FROM unnest($1::timestamptz[]) WITH ORDINALITY AS point(ends_at, ordinal)
       ), states AS (
         SELECT e.*,
                lead(created_at) OVER timeline AS next_at,
                lag(to_status) OVER timeline AS previous_status,
                first_value(created_at) OVER timeline AS first_at
         FROM booking_events e
         WINDOW timeline AS (PARTITION BY booking_id ORDER BY created_at, id)
       ), integrity AS (
         SELECT NOT EXISTS (
           SELECT 1 FROM bookings b
           LEFT JOIN states s ON s.booking_id = b.id AND s.next_at IS NULL
           WHERE s.first_at IS DISTINCT FROM b.created_at OR s.to_status IS DISTINCT FROM b.status
         ) AND NOT EXISTS (
           SELECT 1 FROM states
           WHERE from_status IS DISTINCT FROM previous_status
              OR (previous_status IS NULL AND (action <> 'CREATED' OR to_status <> 'PENDING'))
         ) AS reliable
       )
       SELECT count(*) FILTER (WHERE s.to_status = 'COMPLETED')::int AS "COMPLETED",
              count(*) FILTER (WHERE s.to_status = 'CANCELLED')::int AS "CANCELLED",
              count(*) FILTER (WHERE s.to_status = 'RESOLVED')::int AS "RESOLVED",
              integrity.reliable
       FROM cutoffs point
       CROSS JOIN integrity
       LEFT JOIN states s ON integrity.reliable
                         AND s.to_status IN ('COMPLETED', 'CANCELLED', 'RESOLVED')
                         AND s.created_at < point.ends_at
                         AND (s.next_at IS NULL OR s.next_at >= point.ends_at)
       GROUP BY point.ordinal, integrity.reliable
       ORDER BY point.ordinal`,
      [ends],
    );
    return rows.map(({ reliable, ...counts }) => (reliable ? counts : null));
  }

  /** How many bookings the member has on each side, any status (admin member details). */
  async countsFor(
    userId: string,
  ): Promise<{ asReceiver: number; asProvider: number }> {
    const [row] = (await this.dataSource.query(
      `SELECT count(*) FILTER (WHERE "receiver_id" = $1)::int AS "asReceiver",
              count(*) FILTER (WHERE "provider_id" = $1)::int AS "asProvider"
         FROM "bookings" WHERE "receiver_id" = $1 OR "provider_id" = $1`,
      [userId],
    )) as Array<{ asReceiver: number; asProvider: number }>;
    return row;
  }

  /** Several bookings with both sides in one query (for admin lists). */
  findManyWithSides(
    bookingIds: readonly string[],
  ): Promise<BookingWithSides[]> {
    if (bookingIds.length === 0) return Promise.resolve([]);
    return this.dataSource.getRepository(Booking).find({
      where: { id: In([...bookingIds]) },
      relations: { receiver: true, provider: true },
    }) as Promise<BookingWithSides[]>;
  }

  /** The history of the given bookings, oldest first, with each actor (BOOK-15). */
  history(
    bookingIds: readonly string[],
  ): Promise<Array<BookingEvent & { actor?: User | null }>> {
    if (bookingIds.length === 0) return Promise.resolve([]);
    return this.dataSource.getRepository(BookingEvent).find({
      where: { bookingId: In([...bookingIds]) },
      relations: { actor: true },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
  }

  /**
   * When a finished booking ended, for the review window (REV-03):
   * `completedAt`, or the dispute's `resolvedAt` for RESOLVED (the booking has
   * no resolve column). Null while the booking is not finished.
   */
  async endedAt(
    booking: Pick<Booking, 'id' | 'status' | 'completedAt'>,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<Date | null> {
    if (booking.status !== 'RESOLVED') return endOf(booking, null);
    // Read-only, like `details` (the exception in HANDOFF).
    const dispute = await manager.getRepository(Dispute).findOne({
      select: { id: true, resolvedAt: true },
      where: { bookingId: booking.id },
    });
    return endOf(booking, dispute?.resolvedAt ?? null);
  }

  /** The settings `allowedActions` and the action checks read (SRS 18). */
  async ruleSettings(manager?: EntityManager): Promise<RuleSettings> {
    const [receiverFreeCancelHours, maxChangeRequests] = await Promise.all([
      this.settings.getNumber(
        BOOKING_SETTINGS.receiverFreeCancelHours,
        manager,
      ),
      this.settings.getNumber(BOOKING_SETTINGS.maxChangeRequests, manager),
    ]);
    return { receiverFreeCancelHours, maxChangeRequests };
  }

  // ---------------------------------------------------------------------------

  /**
   * Locks a booking scoped to its participant, then lets the action check
   * the caller's side and the booking status.
   * The email goes after commit; the response is the fresh BookingDetails.
   */
  private async act(
    userId: string,
    bookingId: string,
    fn: (ctx: ActionContext) => Promise<ActionResult>,
  ): Promise<BookingDetailsResponse> {
    assertUuid(bookingId);
    const notice = await this.dataSource.transaction(async (manager) => {
      const booking = await this.transitions.lock(manager, bookingId, userId);
      if (!booking) throw notFound();
      const role = roleOf(booking, userId);
      if (!role) throw notFound();
      const rules = await this.ruleSettings(manager);
      const result = await fn({ manager, booking, role, userId, now: new Date(), rules });
      if (result) await this.notifications.record(manager, bookingId, result);
      return result;
    });
    if (notice) void this.notifier.send(bookingId, notice);
    return this.details(bookingId, userId);
  }

  private async details(
    bookingId: string,
    userId: string,
  ): Promise<BookingDetailsResponse> {
    assertUuid(bookingId);
    const booking = await this.findWithSides(bookingId, userId);
    if (!booking) throw notFound();
    const role = roleOf(booking, userId);
    if (!role) throw notFound();

    const [events, rules, dispute, reviewed, reviewWindowDays] =
      await Promise.all([
        this.dataSource.getRepository(BookingEvent).find({
          where: { bookingId },
          relations: { actor: true },
          order: { createdAt: 'ASC', id: 'ASC' },
        }),
        this.ruleSettings(),
        // The read-only exception to "one module owns each table" (see
        // HANDOFF): a look at the dispute and at the caller's review, so
        // bookings never imports the disputes or reviews modules.
        this.dataSource.getRepository(Dispute).findOne({
          select: { id: true, providerRespondedAt: true, resolvedAt: true },
          where: { bookingId },
        }),
        this.dataSource
          .getRepository(Review)
          .existsBy({ bookingId, reviewerId: userId }),
        this.settings.getNumber(BOOKING_SETTINGS.reviewWindowDays),
      ]);
    const endedAt = endOf(booking, dispute?.resolvedAt ?? null);
    return toBookingDetails(
      booking,
      role,
      events,
      new Date(),
      rules,
      dispute
        ? { id: dispute.id, responded: dispute.providerRespondedAt !== null }
        : null,
      { submitted: reviewed, endedAt, windowDays: reviewWindowDays },
    );
  }
}

/** REV-03: COMPLETED ends at `completedAt`, RESOLVED at the dispute's `resolvedAt`. */
function endOf(
  booking: Pick<Booking, 'status' | 'completedAt'>,
  disputeResolvedAt: Date | null,
): Date | null {
  if (booking.status === 'COMPLETED') return booking.completedAt;
  if (booking.status === 'RESOLVED') return disputeResolvedAt;
  return null;
}

/** A malformed id is simply not found (no 500 from PostgreSQL's uuid parser). */
function assertUuid(id: string): void {
  if (!z.uuid().safeParse(id).success) throw notFound();
}

function isUniqueViolation(error: unknown, constraint: string): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driver = error.driverError as { code?: string; constraint?: string };
  return driver.code === '23505' && driver.constraint === constraint;
}

function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Not found');
}

function invalidTransition(): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    'INVALID_STATE_TRANSITION',
    'This action is not allowed in the current booking status',
  );
}

function duplicateOpenBooking(): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    'DUPLICATE_OPEN_BOOKING',
    'You already have an open booking for this service',
  );
}
