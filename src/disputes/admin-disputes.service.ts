import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { AdminActionsService } from '../admin-actions/admin-actions.service.js';
import { BookingTransitions } from '../bookings/booking-transitions.service.js';
import type { BookingWithSides } from '../bookings/bookings.responses.js';
import { BookingsService } from '../bookings/bookings.service.js';
import { pageOf, skipTake, type Page } from '../common/pagination.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type { User } from '../users/user.entity.js';
import { Dispute } from './dispute.entity.js';
import { DisputeNotifier } from './dispute-notifier.service.js';
import { DISPUTE_SETTINGS } from './disputes.constants.js';
import {
  toAdminDispute,
  type AdminDisputeResponse,
} from './disputes.responses.js';
import type {
  AdminDisputesQuery,
  ResolveDisputeInput,
} from './disputes.schemas.js';
import { forbidden, invalidTransition, notFound } from './disputes.service.js';
import { EvidenceService } from './evidence.service.js';

const HOUR_MS = 60 * 60 * 1000;

type DisputeWithResolver = Dispute & { resolver?: User | null };

/**
 * The admin side of disputes (ADM-04, DISP-05..08), behind admin permissions.
 * on /admin/disputes. The admin view includes both members' contacts, the
 * booking and its history; the members' view (DisputesService) never does.
 */
@Injectable()
export class AdminDisputesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly bookings: BookingsService,
    private readonly transitions: BookingTransitions,
    private readonly settings: SettingsService,
    private readonly evidence: EvidenceService,
    private readonly notifier: DisputeNotifier,
    private readonly notifications: NotificationsService,
    private readonly adminActions: AdminActionsService,
  ) {}

  /** GET /admin/disputes: OPEN oldest first (the queue), RESOLVED newest first. */
  async list(query: AdminDisputesQuery): Promise<Page<AdminDisputeResponse>> {
    const [rows, total] = await this.dataSource
      .getRepository(Dispute)
      .findAndCount({
        where: { status: query.status },
        relations: { resolver: true },
        order:
          query.status === 'OPEN'
            ? { createdAt: 'ASC', id: 'ASC' }
            : { resolvedAt: 'DESC', id: 'DESC' },
        ...skipTake(query),
      });
    return pageOf(await this.toAdmin(rows), total, query);
  }

  /** GET /admin/disputes/{id} */
  async get(disputeId: string): Promise<AdminDisputeResponse> {
    if (!z.uuid().safeParse(disputeId).success) throw notFound();
    const dispute = await this.dataSource.getRepository(Dispute).findOne({
      where: { id: disputeId },
      relations: { resolver: true },
    });
    if (!dispute) throw notFound();
    const [view] = await this.toAdmin([dispute]);
    return view;
  }

  /** POST /admin/disputes/{id}/resolve (9.3 #14, SRS 10.3, DISP-06..08). */
  async resolve(
    adminId: string,
    disputeId: string,
    input: ResolveDisputeInput,
  ): Promise<AdminDisputeResponse> {
    if (!z.uuid().safeParse(disputeId).success) throw notFound();
    const waitHours = await this.settings.getNumber(
      DISPUTE_SETTINGS.providerResponseHours,
    );

    await this.dataSource.transaction(async (manager) => {
      const dispute = await manager.getRepository(Dispute).findOne({
        where: { id: disputeId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!dispute) throw notFound();
      if (dispute.status !== 'OPEN')
        throw invalidTransition('This dispute is already resolved');

      const booking = await this.transitions.lock(manager, dispute.bookingId);
      if (!booking) throw notFound();
      // An admin never decides a dispute on their own booking.
      if (booking.receiverId === adminId || booking.providerId === adminId) {
        throw forbidden();
      }
      if (booking.status !== 'DISPUTED') throw invalidTransition();

      // DISP-06: wait for the provider's response or the waiting time, whichever comes first.
      const canDecideAt = new Date(
        dispute.createdAt.getTime() + waitHours * HOUR_MS,
      );
      if (
        dispute.providerRespondedAt === null &&
        Date.now() < canDecideAt.getTime()
      ) {
        throw invalidTransition(
          `Wait for the provider's response or until ${canDecideAt.toISOString()}`,
        );
      }

      const refund = Math.round(
        (booking.pricePoints * input.receiverPercent) / 100,
      );
      const now = new Date();
      await this.transitions.settleDispute(manager, booking, refund);
      await this.transitions.move(
        manager,
        booking,
        'RESOLVED',
        {},
        {
          action: 'RESOLVED',
          actorId: adminId,
          actorRole: 'ADMIN',
          note: `${input.decision} ${input.receiverPercent}%`,
        },
      );
      await manager.update(
        Dispute,
        { id: disputeId },
        {
          status: 'RESOLVED',
          decision: input.decision,
          receiverPercent: input.receiverPercent,
          adminNote: input.adminNote,
          resolvedBy: adminId,
          resolvedAt: now,
        },
      );
      await this.adminActions.log(manager, {
        adminId,
        action: 'DISPUTE_RESOLVED',
        targetType: 'dispute',
        targetId: disputeId,
        details: {
          bookingId: booking.id,
          decision: input.decision,
          receiverPercent: input.receiverPercent,
          refundPoints: refund,
        },
      });
      const data = { disputeId, bookingId: booking.id, serviceTitle: booking.serviceTitle };
      await this.notifications.notify(manager, {
        userId: booking.receiverId, type: 'DISPUTE_RESOLVED',
        data: { ...data, role: 'RECEIVER', points: refund },
      });
      await this.notifications.notify(manager, {
        userId: booking.providerId, type: 'DISPUTE_RESOLVED',
        data: { ...data, role: 'PROVIDER', points: booking.pricePoints - refund },
      });
    });

    void this.notifier.resolved(disputeId);
    return this.get(disputeId);
  }

  /** Dashboard `openDisputes` (ADM-01). */
  countOpen(): Promise<number> {
    return this.dataSource.getRepository(Dispute).countBy({ status: 'OPEN' });
  }

  async openCountsAt(ends: readonly string[]): Promise<Array<number | null>> {
    const rows = await this.dataSource.query<Array<{ count: number | null }>>(
      `WITH integrity AS (
         SELECT NOT EXISTS (
           SELECT 1 FROM disputes
           WHERE (status = 'RESOLVED') <> (resolved_at IS NOT NULL)
              OR resolved_at < created_at
         ) AS reliable
       )
       SELECT CASE WHEN integrity.reliable THEN count(d.id)::int END AS count
       FROM unnest($1::timestamptz[]) WITH ORDINALITY AS point(ends_at, ordinal)
       CROSS JOIN integrity
       LEFT JOIN disputes d ON integrity.reliable AND d.created_at < point.ends_at
                           AND (d.resolved_at IS NULL OR d.resolved_at >= point.ends_at)
       GROUP BY point.ordinal, integrity.reliable
       ORDER BY point.ordinal`,
      [ends],
    );
    return rows.map(({ count }) => count);
  }

  /** Bookings and histories loaded together for the whole page (no query per row). */
  private async toAdmin(
    disputes: DisputeWithResolver[],
  ): Promise<AdminDisputeResponse[]> {
    const bookingIds = disputes.map((d) => d.bookingId);
    const [bookings, events] = await Promise.all([
      this.bookings.findManyWithSides(bookingIds),
      this.bookings.history(bookingIds),
    ]);
    const bookingById = new Map(bookings.map((b) => [b.id, b]));
    const links = (keys: readonly string[]) => this.evidence.links(keys);
    return disputes.map((dispute) =>
      toAdminDispute(
        dispute,
        bookingById.get(dispute.bookingId) as BookingWithSides,
        events.filter((e) => e.bookingId === dispute.bookingId),
        links,
      ),
    );
  }
}
