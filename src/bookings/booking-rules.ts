/**
 * Who may do what on a booking, and when (SRS 9.3, 9.4, 9.6). Pure functions:
 * `allowedActions` (the buttons) and the action endpoints both call these, so
 * a button is shown exactly when its action is accepted.
 */
import type { Booking } from './booking.entity.js';
import type { BookingAction, BookingRole } from './bookings.constants.js';

/** The booking columns the rules read. */
export type RuleBooking = Pick<
  Booking,
  | 'status'
  | 'serviceType'
  | 'scheduledAt'
  | 'dueAt'
  | 'acceptedAt'
  | 'deliveredAt'
  | 'changeRequestsCount'
>;

/** The settings the rules read (SRS 18). */
export interface RuleSettings {
  receiverFreeCancelHours: number;
  maxChangeRequests: number;
}

const HOUR_MS = 60 * 60 * 1000;

/** #2, #3: the provider answers a pending booking. */
export function canAnswer(booking: RuleBooking, role: BookingRole): boolean {
  return role === 'PROVIDER' && booking.status === 'PENDING';
}

/**
 * #4, #6, #7 and the 9.4 table. The provider declines a PENDING booking
 * instead of cancelling it.
 */
export function canCancel(
  booking: RuleBooking,
  role: BookingRole,
  now: Date,
  settings: Pick<RuleSettings, 'receiverFreeCancelHours'>,
): boolean {
  if (booking.status === 'PENDING') return role === 'RECEIVER';
  if (booking.status !== 'ACCEPTED') return false;
  if (role === 'PROVIDER') return true;

  if (booking.serviceType === 'SESSION') {
    // No agreed date yet, or it is still in the future.
    return booking.scheduledAt === null || booking.scheduledAt > now;
  }
  // Deliverable: never delivered AND (inside the free window OR the provider is late).
  if (booking.deliveredAt !== null) return false;
  const insideFreeWindow =
    booking.acceptedAt !== null &&
    now.getTime() - booking.acceptedAt.getTime() <
      settings.receiverFreeCancelHours * HOUR_MS;
  const late = booking.dueAt !== null && booking.dueAt < now;
  return insideFreeWindow || late;
}

/** BOOK-07: the provider sets the agreed date of an accepted session. */
export function canSetSchedule(
  booking: RuleBooking,
  role: BookingRole,
): boolean {
  return (
    role === 'PROVIDER' &&
    booking.status === 'ACCEPTED' &&
    booking.serviceType === 'SESSION'
  );
}

/** #8: a session only once its agreed date (if any) has come; a deliverable any time. */
export function canDeliver(
  booking: RuleBooking,
  role: BookingRole,
  now: Date,
): boolean {
  if (role !== 'PROVIDER' || booking.status !== 'ACCEPTED') return false;
  if (booking.serviceType === 'DELIVERABLE') return true;
  return booking.scheduledAt === null || booking.scheduledAt <= now;
}

/** #9 */
export function canConfirm(booking: RuleBooking, role: BookingRole): boolean {
  return role === 'RECEIVER' && booking.status === 'DELIVERED';
}

/**
 * #11 without the limit: the endpoint answers 422 LIMIT_REACHED when only the
 * limit is missing (the contract's error), and 409 otherwise.
 */
export function canRequestChangesInState(
  booking: RuleBooking,
  role: BookingRole,
): boolean {
  return (
    role === 'RECEIVER' &&
    booking.status === 'DELIVERED' &&
    booking.serviceType === 'DELIVERABLE'
  );
}

export function changeRequestsLeft(
  booking: RuleBooking,
  settings: Pick<RuleSettings, 'maxChangeRequests'>,
): boolean {
  return booking.changeRequestsCount < settings.maxChangeRequests;
}

/**
 * The actions the caller can do now (SRS 9.6, BOOKING-FLOW §6), in the
 * OpenAPI enum order. DISPUTE, RESPOND_TO_DISPUTE and REVIEW belong to the
 * disputes and reviews modules, not built yet, so they are never returned.
 */
export function allowedActions(
  booking: RuleBooking,
  role: BookingRole,
  now: Date,
  settings: RuleSettings,
): BookingAction[] {
  const actions: BookingAction[] = [];
  if (canAnswer(booking, role)) actions.push('ACCEPT', 'DECLINE');
  if (canCancel(booking, role, now, settings)) actions.push('CANCEL');
  if (canSetSchedule(booking, role)) actions.push('SET_SCHEDULE');
  if (canDeliver(booking, role, now)) actions.push('DELIVER');
  if (canConfirm(booking, role)) actions.push('CONFIRM');
  if (
    canRequestChangesInState(booking, role) &&
    changeRequestsLeft(booking, settings)
  ) {
    actions.push('REQUEST_CHANGES');
  }
  return actions;
}
