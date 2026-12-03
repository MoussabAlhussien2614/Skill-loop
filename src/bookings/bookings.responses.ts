import type { ServiceType } from '../pricing/pricing.constants.js';
import type { User } from '../users/user.entity.js';
import {
  toAdminPerson,
  toUserSummary,
  type AdminPerson,
  type UserSummary,
} from '../users/user-summary.js';
import type { BookingEvent } from './booking-event.entity.js';
import type { Booking } from './booking.entity.js';
import {
  allowedActions,
  type RuleDispute,
  type RuleReview,
  type RuleSettings,
} from './booking-rules.js';
import {
  PHONE_VISIBLE_STATUSES,
  type ActorRole,
  type BookingAction,
  type BookingEventAction,
  type BookingRole,
  type BookingStatus,
  type CancelledBy,
} from './bookings.constants.js';

/** A booking loaded with both sides. */
export type BookingWithSides = Booking &
  Required<Pick<Booking, 'receiver' | 'provider'>>;

/** OpenAPI `OtherParty`: phone and WhatsApp link only while BOOK-09 allows. */
export interface OtherPartyResponse extends UserSummary {
  phone: string | null;
  whatsappUrl: string | null;
}

/** OpenAPI `BookingEvent`. */
export interface BookingEventResponse {
  id: string;
  action: BookingEventAction;
  fromStatus: BookingStatus | null;
  toStatus: BookingStatus;
  actorRole: ActorRole;
  actor: UserSummary | null;
  note: string | null;
  createdAt: Date;
}

/** OpenAPI `BookingCore` (SRS 9.7). */
export interface BookingCoreResponse {
  id: string;
  status: BookingStatus;
  serviceId: string;
  serviceTitle: string;
  serviceType: ServiceType;
  categoryId: string;
  durationMinutes: number | null;
  deliveryDays: number | null;
  pricePoints: number;
  note: string;
  scheduledAt: Date | null;
  dueAt: Date | null;
  deliveryNote: string | null;
  deliveryLinks: string[];
  changeRequestsCount: number;
  lastChangeRequestNote: string | null;
  declineReason: string | null;
  cancelledBy: CancelledBy | null;
  cancelReason: string | null;
  expiresAt: Date | null;
  autoCompleteAt: Date | null;
  acceptedAt: Date | null;
  deliveredAt: Date | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** OpenAPI `BookingDetails`: the booking as seen by one of its sides. */
export interface BookingDetailsResponse extends BookingCoreResponse {
  myRole: BookingRole;
  otherParty: OtherPartyResponse;
  allowedActions: BookingAction[];
  disputeId: string | null;
  myReviewSubmitted: boolean;
  events: BookingEventResponse[];
}

/** OpenAPI `BookingListItem`. */
export interface BookingListItemResponse {
  id: string;
  status: BookingStatus;
  myRole: BookingRole;
  serviceId: string;
  serviceTitle: string;
  serviceType: ServiceType;
  pricePoints: number;
  otherParty: UserSummary;
  scheduledAt: Date | null;
  dueAt: Date | null;
  expiresAt: Date | null;
  autoCompleteAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** The side `userId` plays in the booking, or null when they are not part of it. */
export function roleOf(
  booking: Pick<Booking, 'receiverId' | 'providerId'>,
  userId: string,
): BookingRole | null {
  if (booking.receiverId === userId) return 'RECEIVER';
  if (booking.providerId === userId) return 'PROVIDER';
  return null;
}

/** "https://wa.me/962791234567" for "+962791234567". */
export function whatsappUrl(phone: string): string {
  return `https://wa.me/${phone.replace(/\D/g, '')}`;
}

/** The countdowns only make sense in their own status (BOOKING-FLOW §5 field rules). */
function countdowns(booking: Booking) {
  return {
    expiresAt: booking.status === 'PENDING' ? booking.expiresAt : null,
    autoCompleteAt:
      booking.status === 'DELIVERED' ? booking.autoCompleteAt : null,
  };
}

export function toBookingCore(booking: Booking): BookingCoreResponse {
  return {
    id: booking.id,
    status: booking.status,
    serviceId: booking.serviceId,
    serviceTitle: booking.serviceTitle,
    serviceType: booking.serviceType,
    categoryId: booking.categoryId,
    durationMinutes: booking.durationMinutes,
    deliveryDays: booking.deliveryDays,
    pricePoints: booking.pricePoints,
    note: booking.note,
    scheduledAt: booking.scheduledAt,
    dueAt: booking.dueAt,
    deliveryNote: booking.deliveryNote,
    deliveryLinks: booking.deliveryLinks,
    changeRequestsCount: booking.changeRequestsCount,
    lastChangeRequestNote: booking.lastChangeRequestNote,
    declineReason: booking.declineReason,
    cancelledBy: booking.cancelledBy,
    cancelReason: booking.cancelReason,
    ...countdowns(booking),
    acceptedAt: booking.acceptedAt,
    deliveredAt: booking.deliveredAt,
    completedAt: booking.completedAt,
    cancelledAt: booking.cancelledAt,
    createdAt: booking.createdAt,
    updatedAt: booking.updatedAt,
  };
}

function toOtherParty(other: User, status: BookingStatus): OtherPartyResponse {
  const phone =
    PHONE_VISIBLE_STATUSES.includes(status) && other.phone ? other.phone : null;
  return {
    ...toUserSummary(other),
    phone,
    whatsappUrl: phone ? whatsappUrl(phone) : null,
  };
}

export function toEvent(
  event: BookingEvent & { actor?: User | null },
): BookingEventResponse {
  return {
    id: event.id,
    action: event.action,
    fromStatus: event.fromStatus,
    toStatus: event.toStatus,
    actorRole: event.actorRole,
    actor: event.actor ? toUserSummary(event.actor) : null,
    note: event.note,
    createdAt: event.createdAt,
  };
}

export function toBookingDetails(
  booking: BookingWithSides,
  role: BookingRole,
  events: Array<BookingEvent & { actor?: User | null }>,
  now: Date,
  settings: RuleSettings,
  dispute: (RuleDispute & { id: string }) | null = null,
  review: RuleReview | null = null,
): BookingDetailsResponse {
  const other = role === 'RECEIVER' ? booking.provider : booking.receiver;
  return {
    ...toBookingCore(booking),
    myRole: role,
    otherParty: toOtherParty(other, booking.status),
    allowedActions: allowedActions(
      booking,
      role,
      now,
      settings,
      dispute,
      review,
    ),
    disputeId: dispute?.id ?? null,
    myReviewSubmitted: review?.submitted ?? false,
    events: events.map(toEvent),
  };
}

export function toBookingListItem(
  booking: BookingWithSides,
  role: BookingRole,
): BookingListItemResponse {
  const other = role === 'RECEIVER' ? booking.provider : booking.receiver;
  return {
    id: booking.id,
    status: booking.status,
    myRole: role,
    serviceId: booking.serviceId,
    serviceTitle: booking.serviceTitle,
    serviceType: booking.serviceType,
    pricePoints: booking.pricePoints,
    otherParty: toUserSummary(other),
    scheduledAt: booking.scheduledAt,
    dueAt: booking.dueAt,
    ...countdowns(booking),
    createdAt: booking.createdAt,
    updatedAt: booking.updatedAt,
  };
}

/** OpenAPI `AdminBookingListItem` (ADM-09): both sides as `UserSummary`. */
export interface AdminBookingListItemResponse {
  id: string;
  status: BookingStatus;
  serviceTitle: string;
  serviceType: ServiceType;
  pricePoints: number;
  receiver: UserSummary;
  provider: UserSummary;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * OpenAPI `AdminBookingDetails` (ADM-09): every booking field, both sides
 * with their contacts, the dispute and the history. Read-only, so no
 * `allowedActions`.
 */
export interface AdminBookingDetailsResponse extends BookingCoreResponse {
  receiver: AdminPerson;
  provider: AdminPerson;
  disputeId: string | null;
  events: BookingEventResponse[];
}

export function toAdminBookingListItem(
  booking: BookingWithSides,
): AdminBookingListItemResponse {
  return {
    id: booking.id,
    status: booking.status,
    serviceTitle: booking.serviceTitle,
    serviceType: booking.serviceType,
    pricePoints: booking.pricePoints,
    receiver: toUserSummary(booking.receiver),
    provider: toUserSummary(booking.provider),
    createdAt: booking.createdAt,
    updatedAt: booking.updatedAt,
  };
}

export function toAdminBookingDetails(
  booking: BookingWithSides,
  events: Array<BookingEvent & { actor?: User | null }>,
  disputeId: string | null,
): AdminBookingDetailsResponse {
  return {
    ...toBookingCore(booking),
    receiver: toAdminPerson(booking.receiver),
    provider: toAdminPerson(booking.provider),
    disputeId,
    events: events.map(toEvent),
  };
}
