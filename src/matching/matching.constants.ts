/** The matching vocabulary (SRS 8.3, 18). */

export const MATCHING_SETTINGS = {
  /** SRCH-06: balanced when |theirs − mine| ≤ this % of the higher price. */
  balancedPercent: 'matching.balanced_percent',
} as const;

/**
 * Bookings that show what a provider wanted as a receiver (SRCH-05): any
 * status except these. Expired bookings end as CANCELLED, so they don't count.
 */
export const NOT_A_WANT_STATUSES = ['DECLINED', 'CANCELLED'] as const;
