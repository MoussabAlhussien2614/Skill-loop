import type { BookingEvent } from '../bookings/booking-event.entity.js';
import {
  toBookingCore,
  toEvent,
  type BookingCoreResponse,
  type BookingEventResponse,
  type BookingWithSides,
} from '../bookings/bookings.responses.js';
import type { User } from '../users/user.entity.js';
import {
  toAdminPerson,
  toUserSummary,
  type AdminPerson,
  type UserSummary,
} from '../users/user-summary.js';
import type { Dispute } from './dispute.entity.js';
import type {
  DisputeDecision,
  DisputeReason,
  DisputeStatus,
} from './disputes.constants.js';

/** OpenAPI `Dispute`: what the two sides see. No contact details. */
export interface DisputeResponse {
  id: string;
  bookingId: string;
  status: DisputeStatus;
  reason: DisputeReason;
  description: string;
  /** 15-minute signed links. */
  receiverImages: string[];
  providerResponse: string | null;
  providerImages: string[];
  providerRespondedAt: Date | null;
  decision: DisputeDecision | null;
  receiverPercent: number | null;
  adminNote: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
}

/** OpenAPI `AdminDispute`: everything the admin needs to decide (DISP-05). */
export interface AdminDisputeResponse extends DisputeResponse {
  receiver: AdminPerson;
  provider: AdminPerson;
  booking: BookingCoreResponse;
  events: BookingEventResponse[];
  resolvedBy: UserSummary | null;
}

/** Stored keys → links; injected so the mapper stays pure. */
export type LinkImages = (keys: readonly string[]) => string[];

export function toDispute(
  dispute: Dispute,
  links: LinkImages,
): DisputeResponse {
  return {
    id: dispute.id,
    bookingId: dispute.bookingId,
    status: dispute.status,
    reason: dispute.reason,
    description: dispute.description,
    receiverImages: links(dispute.receiverImages),
    providerResponse: dispute.providerResponse,
    providerImages: links(dispute.providerImages),
    providerRespondedAt: dispute.providerRespondedAt,
    decision: dispute.decision,
    receiverPercent: dispute.receiverPercent,
    adminNote: dispute.adminNote,
    resolvedAt: dispute.resolvedAt,
    createdAt: dispute.createdAt,
  };
}

export function toAdminDispute(
  dispute: Dispute & { resolver?: User | null },
  booking: BookingWithSides,
  events: Array<BookingEvent & { actor?: User | null }>,
  links: LinkImages,
): AdminDisputeResponse {
  return {
    ...toDispute(dispute, links),
    receiver: toAdminPerson(booking.receiver),
    provider: toAdminPerson(booking.provider),
    booking: toBookingCore(booking),
    events: events.map(toEvent),
    resolvedBy: dispute.resolver ? toUserSummary(dispute.resolver) : null,
  };
}
