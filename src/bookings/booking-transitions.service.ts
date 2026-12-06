import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ServicesService } from '../services/services.service.js';
import { UsersService } from '../users/users.service.js';
import type { BalanceChange } from '../wallet/wallet.service.js';
import { WalletService } from '../wallet/wallet.service.js';
import { bookingForParticipant } from './booking-access.js';
import { BookingEvent } from './booking-event.entity.js';
import { Booking } from './booking.entity.js';
import type {
  ActorRole,
  BookingEventAction,
  BookingStatus,
} from './bookings.constants.js';

export interface EventInfo {
  action: BookingEventAction;
  actorId: string | null;
  actorRole: ActorRole;
  note?: string | null;
}

/**
 * The writes every booking change shares, for the endpoints and the jobs.
 * Each runs in the caller's transaction, on a booking row the caller locked
 * and whose status it checked. Points move only through WalletService
 * (WAL-R3, WAL-R4); the unique (booking_id, type, user_id) index makes a
 * second refund or payment for the same booking impossible (WAL-R5).
 */
@Injectable()
export class BookingTransitions {
  constructor(
    private readonly wallet: WalletService,
    private readonly services: ServicesService,
    private readonly users: UsersService,
  ) {}

  /**
   * The booking, locked for the rest of the caller's transaction, or null.
   * For other modules (disputes) that change a booking through `move`.
   */
  lock(
    manager: EntityManager,
    bookingId: string,
    participantId?: string,
  ): Promise<Booking | null> {
    return manager.getRepository(Booking).findOne({
      where: participantId === undefined
        ? { id: bookingId }
        : bookingForParticipant(bookingId, participantId),
      lock: { mode: 'pessimistic_write' },
    });
  }

  /** Saves the changes and one history row (BOOK-15). `to` may equal the current status (SCHEDULE_SET). */
  async move(
    manager: EntityManager,
    booking: Booking,
    to: BookingStatus,
    changes: Partial<Booking>,
    event: EventInfo,
  ): Promise<void> {
    await manager.update(
      Booking,
      { id: booking.id },
      { ...changes, status: to },
    );
    await manager.insert(BookingEvent, {
      bookingId: booking.id,
      action: event.action,
      fromStatus: booking.status,
      toStatus: to,
      actorId: event.actorId,
      actorRole: event.actorRole,
      note: event.note ?? null,
    });
  }

  /** 9.3 #1: available −P, held +P. Throws INSUFFICIENT_POINTS (with pointsNeeded) when short. */
  async hold(manager: EntityManager, booking: Booking): Promise<void> {
    await this.wallet.apply(manager, {
      userId: booking.receiverId,
      type: 'BOOKING_HOLD',
      availableChange: -booking.pricePoints,
      heldChange: booking.pricePoints,
      bookingId: booking.id,
    });
  }

  /** Declined or cancelled (9.3 #3-#7): held −P, available +P. */
  async refund(manager: EntityManager, booking: Booking): Promise<void> {
    await this.wallet.apply(manager, {
      userId: booking.receiverId,
      type: 'BOOKING_REFUND',
      availableChange: booking.pricePoints,
      heldChange: -booking.pricePoints,
      bookingId: booking.id,
    });
  }

  /**
   * Completed (9.3 #9, #10): receiver held −P, provider available +P, and the
   * completed counters +1 (SRV-09, SRS 5.5; provider only). The two balance
   * changes run in user-id order so two bookings between the same members in
   * opposite roles can't deadlock each other.
   */
  async complete(manager: EntityManager, booking: Booking): Promise<void> {
    const changes: BalanceChange[] = [
      {
        userId: booking.receiverId,
        type: 'BOOKING_PAYMENT',
        availableChange: 0,
        heldChange: -booking.pricePoints,
        bookingId: booking.id,
      },
      {
        userId: booking.providerId,
        type: 'BOOKING_EARNING',
        availableChange: booking.pricePoints,
        bookingId: booking.id,
      },
    ];
    changes.sort((a, b) => a.userId.localeCompare(b.userId));
    for (const change of changes) await this.wallet.apply(manager, change);

    await this.services.incrementCompleted(manager, booking.serviceId);
    await this.users.incrementCompletedBookings(manager, booking.providerId);
  }

  /**
   * Resolved dispute (9.3 #14, SRS 10.3): receiver held −P and available
   * +refund (DISPUTE_REFUND); provider +(P − refund) (DISPUTE_EARNING, only
   * when above 0). User-id order, as in `complete`. No completed counters:
   * RESOLVED is not COMPLETED.
   */
  async settleDispute(
    manager: EntityManager,
    booking: Booking,
    refund: number,
  ): Promise<void> {
    const earning = booking.pricePoints - refund;
    const changes: BalanceChange[] = [
      {
        userId: booking.receiverId,
        type: 'DISPUTE_REFUND',
        availableChange: refund,
        heldChange: -booking.pricePoints,
        bookingId: booking.id,
      },
    ];
    if (earning > 0) {
      changes.push({
        userId: booking.providerId,
        type: 'DISPUTE_EARNING',
        availableChange: earning,
        bookingId: booking.id,
      });
    }
    changes.sort((a, b) => a.userId.localeCompare(b.userId));
    for (const change of changes) await this.wallet.apply(manager, change);
  }
}
