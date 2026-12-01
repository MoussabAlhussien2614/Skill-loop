/** The bookings vocabulary (SRS 9.2, 9.7, 9.8, 9.10). */

export const BOOKING_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'DECLINED',
  'CANCELLED',
  'DELIVERED',
  'COMPLETED',
  'DISPUTED',
  'RESOLVED',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** A receiver may have only one of these per service at a time (BOOK-16). */
export const OPEN_BOOKING_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'DELIVERED',
  'DISPUTED',
] as const satisfies readonly BookingStatus[];

/** The other side's phone is visible only in these (BOOK-09). */
export const PHONE_VISIBLE_STATUSES: readonly BookingStatus[] = [
  'ACCEPTED',
  'DELIVERED',
  'DISPUTED',
];

export const BOOKING_ROLES = ['RECEIVER', 'PROVIDER'] as const;
export type BookingRole = (typeof BOOKING_ROLES)[number];

export const CANCELLED_BY = ['RECEIVER', 'PROVIDER', 'SYSTEM'] as const;
export type CancelledBy = (typeof CANCELLED_BY)[number];

export const ACTOR_ROLES = ['RECEIVER', 'PROVIDER', 'SYSTEM', 'ADMIN'] as const;
export type ActorRole = (typeof ACTOR_ROLES)[number];

/** OpenAPI `BookingAction`: what the current user can do now (9.10). */
export const BOOKING_ACTIONS = [
  'ACCEPT',
  'DECLINE',
  'CANCEL',
  'SET_SCHEDULE',
  'DELIVER',
  'CONFIRM',
  'REQUEST_CHANGES',
  'DISPUTE',
  'RESPOND_TO_DISPUTE',
  'REVIEW',
] as const;
export type BookingAction = (typeof BOOKING_ACTIONS)[number];

/** `booking_events.action` values (BOOKING-FLOW §5). */
export type BookingEventAction =
  | 'CREATED'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'SCHEDULE_SET'
  | 'DELIVERED'
  | 'CHANGES_REQUESTED'
  | 'CONFIRMED'
  | 'AUTO_COMPLETED'
  | 'DISPUTED'
  | 'RESOLVED';

/** The reason written when a member's suspension cancels their PENDING bookings (SRS 9.5). */
export const SUSPENSION_CANCEL_REASON = 'The member was suspended';

/** The reason the system writes when a pending booking runs out of time (9.3 #5). */
export const EXPIRED_REASON = 'EXPIRED';

/** SRS 18 booking settings. */
export const BOOKING_SETTINGS = {
  pendingExpiryHours: 'booking.pending_expiry_hours',
  autoCompleteHours: 'booking.auto_complete_hours',
  maxChangeRequests: 'booking.max_change_requests',
  changeRedeliveryDays: 'booking.change_redelivery_days',
  receiverFreeCancelHours: 'booking.receiver_free_cancel_hours',
  reminderHoursBefore: 'booking.reminder_hours_before',
  /** REV-03: the `REVIEW` action and POST /bookings/{id}/review both read it. */
  reviewWindowDays: 'review.window_days',
} as const;
