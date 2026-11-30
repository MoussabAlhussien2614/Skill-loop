/** The disputes vocabulary (SRS 10.2). */

export const DISPUTE_REASONS = [
  'PROVIDER_NO_SHOW',
  'NOT_DELIVERED',
  'POOR_QUALITY',
  'NOT_AS_DESCRIBED',
  'OTHER',
] as const;
export type DisputeReason = (typeof DISPUTE_REASONS)[number];

export const DISPUTE_STATUSES = ['OPEN', 'RESOLVED'] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

/** REFUND_RECEIVER = receiverPercent 100, PAY_PROVIDER = 0, SPLIT = 1-99 (DISP-07). */
export const DISPUTE_DECISIONS = [
  'REFUND_RECEIVER',
  'PAY_PROVIDER',
  'SPLIT',
] as const;
export type DisputeDecision = (typeof DISPUTE_DECISIONS)[number];

/** SRS 18 settings the disputes read. */
export const DISPUTE_SETTINGS = {
  maxImages: 'dispute.max_images',
  providerResponseHours: 'dispute.provider_response_hours',
  maxImageMb: 'upload.max_image_mb',
} as const;

/** Fixed upper bounds for the upload itself; the settings can only lower them. */
export const UPLOAD_MAX_FILES = 5;
export const UPLOAD_MAX_FILE_BYTES = 5 * 1024 * 1024;

/** The storage folder for dispute evidence. */
export const EVIDENCE_FOLDER = 'disputes';
