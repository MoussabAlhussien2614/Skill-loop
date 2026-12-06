import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, QueryFailedError } from 'typeorm';
import { z } from 'zod';
import { canDispute } from '../bookings/booking-rules.js';
import { BookingTransitions } from '../bookings/booking-transitions.service.js';
import { roleOf } from '../bookings/bookings.responses.js';
import { BookingsService } from '../bookings/bookings.service.js';
import { AppException } from '../common/app.exception.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { User } from '../users/user.entity.js';
import { Dispute } from './dispute.entity.js';
import { DisputeNotifier } from './dispute-notifier.service.js';
import { toDispute, type DisputeResponse } from './disputes.responses.js';
import type {
  DisputeResponseInput,
  OpenDisputeInput,
} from './disputes.schemas.js';
import type { UploadedImage } from './evidence-files.interceptor.js';
import { EvidenceService } from './evidence.service.js';

/**
 * Disputes as the two sides of a booking see them (SRS 10): open (receiver),
 * read (either side), respond once (provider). Side checks happen here, as
 * in bookings. The admin side is AdminDisputesService.
 */
@Injectable()
export class DisputesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly bookings: BookingsService,
    private readonly transitions: BookingTransitions,
    private readonly evidence: EvidenceService,
    private readonly notifier: DisputeNotifier,
    private readonly notifications: NotificationsService,
  ) {}

  /** POST /bookings/{id}/dispute (9.3 #12, #13; DISP-01..03). */
  async open(
    userId: string,
    bookingId: string,
    input: OpenDisputeInput,
    files: readonly UploadedImage[],
  ): Promise<DisputeResponse> {
    const images = await this.evidence.check(files);

    // Friendly answers before any file is written; repeated on the locked row below.
    const booking = await this.bookings.findWithSides(bookingId, userId);
    if (!booking) throw notFound();
    if (roleOf(booking, userId) !== 'RECEIVER') throw forbidden();
    await this.assertNoDispute(bookingId);
    if (!canDispute(booking, 'RECEIVER', new Date())) throw invalidTransition();

    const keys = await this.evidence.save(images);
    let disputeId: string;
    try {
      disputeId = await this.dataSource.transaction(async (manager) => {
        const locked = await this.transitions.lock(manager, bookingId, userId);
        if (!locked) throw notFound();
        if (roleOf(locked, userId) !== 'RECEIVER') throw forbidden();
        if (await manager.getRepository(Dispute).existsBy({ bookingId })) {
          throw disputeExists();
        }
        if (!canDispute(locked, 'RECEIVER', new Date()))
          throw invalidTransition();

        const dispute = manager.getRepository(Dispute).create({
          bookingId,
          openedBy: userId,
          reason: input.reason,
          description: input.description,
          receiverImages: keys,
        });
        try {
          await manager.getRepository(Dispute).insert(dispute);
        } catch (error) {
          // UNIQUE(booking_id): the last line against two opens at once.
          if (isUniqueViolation(error)) throw disputeExists();
          throw error;
        }
        // DISP-03: points stay held (frozen) and the auto-complete timer stops.
        await this.transitions.move(
          manager,
          locked,
          'DISPUTED',
          { autoCompleteAt: null },
          {
            action: 'DISPUTED',
            actorId: userId,
            actorRole: 'RECEIVER',
            note: input.reason,
          },
        );
        const data = { disputeId: dispute.id, bookingId, serviceTitle: locked.serviceTitle };
        await this.notifications.notify(manager, {
          userId: locked.providerId, type: 'DISPUTE_OPENED',
          data: { ...data, otherPartyName: booking.receiver.fullName },
        });
        const admins = await manager.find(User, {
          where: { role: 'ADMIN', status: 'ACTIVE' }, select: { id: true },
        });
        await this.notifications.notify(manager, {
          userIds: admins.map((admin) => admin.id), type: 'DISPUTE_QUEUED', data,
        });
        return dispute.id;
      });
    } catch (error) {
      await this.evidence.discard(keys);
      throw error;
    }

    void this.notifier.opened(disputeId);
    return this.get(userId, disputeId);
  }

  /** GET /disputes/{id}: either side of the booking. */
  async get(userId: string, disputeId: string): Promise<DisputeResponse> {
    const dispute = await this.findForParticipant(disputeId, userId);
    return toDispute(dispute, (keys) => this.evidence.links(keys));
  }

  /** POST /disputes/{id}/response (DISP-04): the provider, once, while OPEN. */
  async respond(
    userId: string,
    disputeId: string,
    input: DisputeResponseInput,
    files: readonly UploadedImage[],
  ): Promise<DisputeResponse> {
    const images = await this.evidence.check(files);

    const dispute = await this.findForParticipant(disputeId, userId);
    if (dispute.booking?.providerId !== userId) throw forbidden();
    assertCanRespond(dispute);

    const keys = await this.evidence.save(images);
    try {
      await this.dataSource.transaction(async (manager) => {
        const locked = await manager.getRepository(Dispute).findOne({
          where: { id: disputeId, bookingId: dispute.bookingId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!locked) throw notFound();
        assertCanRespond(locked);
        await manager.update(
          Dispute,
          { id: disputeId, bookingId: dispute.bookingId },
          {
            providerResponse: input.response,
            providerImages: keys,
            providerRespondedAt: new Date(),
          },
        );
      });
    } catch (error) {
      await this.evidence.discard(keys);
      throw error;
    }
    return this.get(userId, disputeId);
  }

  private async findForParticipant(disputeId: string, userId: string): Promise<Dispute> {
    if (!z.uuid().safeParse(disputeId).success) throw notFound();
    const dispute = await this.dataSource
      .getRepository(Dispute)
      .findOne({
        where: [
          { id: disputeId, booking: { receiverId: userId } },
          { id: disputeId, booking: { providerId: userId } },
        ],
        relations: { booking: true },
      });
    if (!dispute) throw notFound();
    return dispute;
  }

  private async assertNoDispute(bookingId: string): Promise<void> {
    if (await this.dataSource.getRepository(Dispute).existsBy({ bookingId })) {
      throw disputeExists();
    }
  }
}

/** Once (409 ALREADY_EXISTS), and only while OPEN (409 INVALID_STATE_TRANSITION). */
function assertCanRespond(dispute: Dispute): void {
  if (dispute.providerRespondedAt !== null) {
    throw new AppException(
      HttpStatus.CONFLICT,
      'ALREADY_EXISTS',
      'You already responded to this dispute',
    );
  }
  if (dispute.status !== 'OPEN') throw invalidTransition();
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof QueryFailedError &&
    (error.driverError as { code?: string }).code === '23505'
  );
}

export function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Not found');
}

export function forbidden(): AppException {
  return new AppException(
    HttpStatus.FORBIDDEN,
    'FORBIDDEN',
    'You are not allowed to do this',
  );
}

export function invalidTransition(message?: string): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    'INVALID_STATE_TRANSITION',
    message ?? 'This action is not allowed in the current status',
  );
}

function disputeExists(): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    'DISPUTE_EXISTS',
    'This booking already has a dispute',
  );
}
