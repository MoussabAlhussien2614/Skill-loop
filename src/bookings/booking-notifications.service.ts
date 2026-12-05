import { Injectable, Logger } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { NotificationInput } from '../notifications/notification-types.js';
import { Booking } from './booking.entity.js';
import type { BookingNotice } from './booking-notifier.service.js';
import type { BookingWithSides } from './bookings.responses.js';

export function bookingNotificationTargets(
  booking: BookingWithSides,
  notice: BookingNotice,
): NotificationInput[] {
  const { receiver, provider } = booking;
  const data = {
    bookingId: booking.id,
    serviceId: booking.serviceId,
    serviceTitle: booking.serviceTitle,
  };
  const toReceiver = { ...data, otherPartyName: provider.fullName };
  const toProvider = { ...data, otherPartyName: receiver.fullName };
  switch (notice) {
    case 'REQUESTED':
      return [
        { userId: provider.id, type: 'BOOKING_REQUESTED', data: toProvider },
      ];
    case 'ACCEPTED':
      return [
        { userId: receiver.id, type: 'BOOKING_ACCEPTED', data: toReceiver },
      ];
    case 'DECLINED':
      return [
        {
          userId: receiver.id,
          type: 'BOOKING_DECLINED',
          data: { ...toReceiver, refundedPoints: booking.pricePoints },
        },
      ];
    case 'CANCELLED':
      return booking.cancelledBy === 'PROVIDER'
        ? [
            {
              userId: receiver.id,
              type: 'BOOKING_CANCELLED',
              data: { ...toReceiver, refundedPoints: booking.pricePoints },
            },
          ]
        : [
            {
              userId: provider.id,
              type: 'BOOKING_CANCELLED',
              data: toProvider,
            },
          ];
    case 'DELIVERED':
      return [
        {
          userId: receiver.id,
          type: 'BOOKING_DELIVERED',
          data: {
            ...toReceiver,
            autoCompleteAt: booking.autoCompleteAt?.toISOString(),
          },
        },
      ];
    case 'CHANGES_REQUESTED':
      return [
        {
          userId: provider.id,
          type: 'BOOKING_CHANGES_REQUESTED',
          data: toProvider,
        },
      ];
    case 'COMPLETED':
      return [
        {
          userId: receiver.id,
          type: 'BOOKING_COMPLETED',
          data: { ...toReceiver, role: 'RECEIVER' },
        },
        {
          userId: provider.id,
          type: 'BOOKING_COMPLETED',
          data: {
            ...toProvider,
            role: 'PROVIDER',
            points: booking.pricePoints,
          },
        },
      ];
    case 'EXPIRED':
      return [
        {
          userId: receiver.id,
          type: 'BOOKING_EXPIRED',
          data: { ...data, refundedPoints: booking.pricePoints },
        },
      ];
    case 'REMINDER': {
      const scheduledAt = booking.scheduledAt?.toISOString();
      return [
        {
          userId: receiver.id,
          type: 'SESSION_REMINDER',
          data: { ...toReceiver, scheduledAt },
        },
        {
          userId: provider.id,
          type: 'SESSION_REMINDER',
          data: { ...toProvider, scheduledAt },
        },
      ];
    }
  }
}

@Injectable()
export class BookingNotifications {
  private readonly logger = new Logger(BookingNotifications.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly notifications: NotificationsService,
  ) {}

  async record(
    manager: EntityManager | null,
    id: string,
    notice: BookingNotice,
  ): Promise<void> {
    if (manager) {
      await manager
        .transaction((reader) => this.loadAndRecord(reader, id, notice))
        .catch((error: unknown) => {
          this.logger.error(
            `Could not load booking for ${notice} notification`,
            error,
          );
        });
    } else {
      await this.loadAndRecord(null, id, notice).catch((error: unknown) => {
        this.logger.error(
          `Could not load booking for ${notice} notification`,
          error,
        );
      });
    }
  }

  async suspension(
    manager: EntityManager,
    booking: Booking,
    suspendedUserId: string,
  ): Promise<void> {
    const refund = booking.providerId === suspendedUserId;
    await this.notifications.notify(manager, {
      userId: refund ? booking.receiverId : booking.providerId,
      type: 'BOOKING_CANCELLED',
      data: {
        bookingId: booking.id,
        serviceId: booking.serviceId,
        serviceTitle: booking.serviceTitle,
        reason: 'SUSPENSION',
        refundedPoints: refund ? booking.pricePoints : undefined,
      },
    });
  }

  private async loadAndRecord(
    manager: EntityManager | null,
    id: string,
    notice: BookingNotice,
  ): Promise<void> {
    const booking = (await (manager ?? this.dataSource.manager).findOne(
      Booking,
      {
        where: { id },
        relations: { receiver: true, provider: true },
      },
    )) as BookingWithSides | null;
    if (!booking) return;
    // An EntityManager in a transaction uses one query runner. Savepoints must be sequential.
    for (const target of bookingNotificationTargets(booking, notice)) {
      await this.notifications.notify(manager, target);
    }
  }
}
