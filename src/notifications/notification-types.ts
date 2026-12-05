export const NOTIFICATION_TYPES = [
  'BOOKING_REQUESTED',
  'BOOKING_ACCEPTED',
  'BOOKING_DECLINED',
  'BOOKING_CANCELLED',
  'BOOKING_DELIVERED',
  'BOOKING_CHANGES_REQUESTED',
  'BOOKING_COMPLETED',
  'BOOKING_EXPIRED',
  'SESSION_REMINDER',
  'DISPUTE_OPENED',
  'DISPUTE_QUEUED',
  'DISPUTE_RESOLVED',
  'POINTS_PURCHASED',
  'PAYMENT_FAILED',
  'FIRST_SERVICE_POINTS',
  'BADGE_APPROVED',
  'BADGE_REJECTED',
  'BADGE_REMOVED',
  'SUGGESTION_ACCEPTED',
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface NotificationData {
  bookingId?: string;
  serviceId?: string;
  paymentId?: string;
  disputeId?: string;
  requestId?: string;
  categoryId?: string;
  serviceTitle?: string;
  otherPartyName?: string;
  points?: number;
  refundedPoints?: number;
  bonusPoints?: number;
  autoCompleteAt?: string;
  scheduledAt?: string;
  canRequestAt?: string | null;
  role?: 'PROVIDER' | 'RECEIVER';
  decision?: 'APPROVED' | 'MERGED';
  reason?: 'SUSPENSION';
  categoryNameAr?: string;
  categoryNameEn?: string;
}

export interface NotificationTarget {
  kind:
    | 'BOOKING'
    | 'PAYMENT'
    | 'WALLET'
    | 'VERIFICATION'
    | 'DISPUTE'
    | 'SERVICES'
    | 'PROFILE';
  id: string | null;
}

export type NotificationInput = {
  type: NotificationType;
  data: NotificationData;
} & ({ userId: string } | { userIds: readonly string[] });
