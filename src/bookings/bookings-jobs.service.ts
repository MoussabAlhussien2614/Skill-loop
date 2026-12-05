import { Injectable } from '@nestjs/common';
import { DataSource, LessThanOrEqual, type EntityManager } from 'typeorm';
import { SettingsService } from '../settings/settings.service.js';
import { Booking } from './booking.entity.js';
import { BookingNotifications } from './booking-notifications.service.js';
import { BookingNotifier } from './booking-notifier.service.js';
import { BookingTransitions } from './booking-transitions.service.js';
import {
  BOOKING_SETTINGS,
  EXPIRED_REASON,
  type BookingStatus,
} from './bookings.constants.js';

const HOUR_MS = 60 * 60 * 1000;
/** Most bookings handled per run; the next run takes the rest. */
const BATCH = 100;

/**
 * The scheduled booking work (SRS 9.9). Each booking is handled in its own
 * transaction: it is locked with SKIP LOCKED and its status re-checked, so a
 * booking someone just confirmed or cancelled is left alone, and two app
 * instances never handle the same one.
 */
@Injectable()
export class BookingsJobsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: SettingsService,
    private readonly transitions: BookingTransitions,
    private readonly notifier: BookingNotifier,
    private readonly notifications: BookingNotifications,
  ) {}

  /** 9.3 #5: PENDING past `expiresAt` → CANCELLED (reason EXPIRED) + refund. Returns how many. */
  async expireDue(now: Date = new Date()): Promise<number> {
    const ids = await this.dueIds('PENDING', 'expiresAt', now);
    let done = 0;
    for (const id of ids) {
      const changed = await this.dataSource.transaction(async (manager) => {
        const booking = await this.lockIfStill(
          manager,
          id,
          'PENDING',
          'expiresAt',
          now,
        );
        if (!booking) return false;
        await this.transitions.move(
          manager,
          booking,
          'CANCELLED',
          {
            cancelledBy: 'SYSTEM',
            cancelReason: EXPIRED_REASON,
            cancelledAt: now,
          },
          {
            action: 'EXPIRED',
            actorId: null,
            actorRole: 'SYSTEM',
            note: EXPIRED_REASON,
          },
        );
        await this.transitions.refund(manager, booking);
        await this.notifications.record(manager, id, 'EXPIRED');
        return true;
      });
      if (changed) {
        done += 1;
        void this.notifier.send(id, 'EXPIRED');
      }
    }
    return done;
  }

  /** 9.3 #10: DELIVERED past `autoCompleteAt` → COMPLETED + payment. Returns how many. */
  async autoCompleteDue(now: Date = new Date()): Promise<number> {
    const ids = await this.dueIds('DELIVERED', 'autoCompleteAt', now);
    let done = 0;
    for (const id of ids) {
      const changed = await this.dataSource.transaction(async (manager) => {
        const booking = await this.lockIfStill(
          manager,
          id,
          'DELIVERED',
          'autoCompleteAt',
          now,
        );
        if (!booking) return false;
        await this.transitions.move(
          manager,
          booking,
          'COMPLETED',
          { completedAt: now },
          { action: 'AUTO_COMPLETED', actorId: null, actorRole: 'SYSTEM' },
        );
        await this.transitions.complete(manager, booking);
        await this.notifications.record(manager, id, 'COMPLETED');
        return true;
      });
      if (changed) {
        done += 1;
        void this.notifier.send(id, 'COMPLETED');
      }
    }
    return done;
  }

  /**
   * 9.9: email both sides once, `booking.reminder_hours_before` before the
   * agreed date. The claim is one conditional UPDATE, so a reminder goes out
   * once even with several instances. Returns how many bookings were reminded.
   */
  async sendReminders(now: Date = new Date()): Promise<number> {
    const hours = await this.settings.getNumber(
      BOOKING_SETTINGS.reminderHoursBefore,
    );
    const until = new Date(now.getTime() + hours * HOUR_MS);
    const claimed = (await this.dataSource.query(
      `UPDATE "bookings" SET "reminder_sent_at" = $1
        WHERE "id" IN (
          SELECT "id" FROM "bookings"
           WHERE "status" = 'ACCEPTED' AND "service_type" = 'SESSION'
             AND "reminder_sent_at" IS NULL
             AND "scheduled_at" > $1 AND "scheduled_at" <= $2
           ORDER BY "scheduled_at"
           LIMIT ${BATCH}
           FOR UPDATE SKIP LOCKED)
        RETURNING "id"`,
      [now, until],
    )) as [Array<{ id: string }>, number]; // TypeORM returns [rows, count] for UPDATE
    const rows = claimed[0];
    for (const { id } of rows) {
      void this.notifier.send(id, 'REMINDER');
      void this.notifications.record(null, id, 'REMINDER');
    }
    return rows.length;
  }

  private async dueIds(
    status: BookingStatus,
    column: 'expiresAt' | 'autoCompleteAt',
    now: Date,
  ): Promise<string[]> {
    const rows = await this.dataSource.getRepository(Booking).find({
      select: { id: true },
      where: { status, [column]: LessThanOrEqual(now) },
      order: { [column]: 'ASC' },
      take: BATCH,
    });
    return rows.map((row) => row.id);
  }

  /** The booking, locked, only if it is still due; null when someone changed it or holds it. */
  private lockIfStill(
    manager: EntityManager,
    id: string,
    status: BookingStatus,
    column: 'expiresAt' | 'autoCompleteAt',
    now: Date,
  ): Promise<Booking | null> {
    return manager
      .getRepository(Booking)
      .createQueryBuilder('booking')
      .setLock('pessimistic_write')
      .setOnLocked('skip_locked')
      .where('booking.id = :id', { id })
      .andWhere('booking.status = :status', { status })
      .andWhere(`booking.${column} <= :now`, { now })
      .getOne();
  }
}
