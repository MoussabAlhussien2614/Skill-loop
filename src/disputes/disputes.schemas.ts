import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';
import {
  DISPUTE_DECISIONS,
  DISPUTE_REASONS,
  DISPUTE_STATUSES,
} from './disputes.constants.js';

/*
 * OpenAPI CreateDisputeForm, DisputeResponseForm (multipart: these are the text
 * fields; the images arrive as files) and ResolveDisputeRequest (JSON).
 */

export const openDisputeSchema = z.strictObject({
  reason: z.enum(DISPUTE_REASONS),
  description: z.string().trim().min(20).max(2000),
});
export type OpenDisputeInput = z.infer<typeof openDisputeSchema>;

export const disputeResponseSchema = z.strictObject({
  response: z.string().trim().min(1).max(2000),
});
export type DisputeResponseInput = z.infer<typeof disputeResponseSchema>;

/** DISP-07: the decision and the percentage must agree. */
export const resolveDisputeSchema = z
  .strictObject({
    decision: z.enum(DISPUTE_DECISIONS),
    receiverPercent: z.number().int().min(0).max(100),
    adminNote: z.string().trim().min(10).max(1000),
  })
  .refine(
    ({ decision, receiverPercent }) =>
      decision === 'REFUND_RECEIVER'
        ? receiverPercent === 100
        : decision === 'PAY_PROVIDER'
          ? receiverPercent === 0
          : receiverPercent >= 1 && receiverPercent <= 99,
    {
      path: ['receiverPercent'],
      message:
        'Must be 100 for REFUND_RECEIVER, 0 for PAY_PROVIDER, 1-99 for SPLIT',
    },
  );
export type ResolveDisputeInput = z.infer<typeof resolveDisputeSchema>;

/** GET /admin/disputes: OPEN by default (the work queue, ADM-04). */
export const adminDisputesQuerySchema = pageQuerySchema.extend({
  status: z.enum(DISPUTE_STATUSES).default('OPEN'),
});
export type AdminDisputesQuery = z.infer<typeof adminDisputesQuerySchema>;
