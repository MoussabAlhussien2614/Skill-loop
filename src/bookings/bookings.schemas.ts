import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';
import { BOOKING_STATUSES } from './bookings.constants.js';

/*
 * Request schemas for the bookings routes (OpenAPI CreateBookingRequest,
 * DeclineBookingRequest, CancelBookingRequest, ScheduleRequest,
 * DeliverRequest, RequestChangesRequest and the GET /bookings query).
 */

/** GET /admin/bookings (ADM-09): `userId` matches either side. */
export const adminBookingsSchema = pageQuerySchema.extend({
  status: z.enum(BOOKING_STATUSES).optional(),
  userId: z.uuid().optional(),
  serviceId: z.uuid().optional(),
});
export type AdminBookingsQuery = z.infer<typeof adminBookingsSchema>;

/** Bodies whose fields are all optional may be sent empty or not at all. */
const optionalBody = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => value ?? {}, schema);

export const createBookingSchema = z.strictObject({
  serviceId: z.uuid(),
  note: z.string().trim().min(10).max(500),
});
export type CreateBookingInput = z.infer<typeof createBookingSchema>;

/** GET /bookings: without `role`, both sides (BOOK-17). */
export const listBookingsSchema = pageQuerySchema.extend({
  role: z.enum(['receiver', 'provider']).optional(),
  status: z.enum(BOOKING_STATUSES).optional(),
});
export type ListBookingsQuery = z.infer<typeof listBookingsSchema>;

const reason = z.string().trim().max(300).optional();

export const declineBookingSchema = optionalBody(z.strictObject({ reason }));
export type DeclineBookingInput = z.infer<typeof declineBookingSchema>;

export const cancelBookingSchema = optionalBody(z.strictObject({ reason }));
export type CancelBookingInput = z.infer<typeof cancelBookingSchema>;

/** BOOK-07: an ISO 8601 date-time in the future. */
export const scheduleBookingSchema = z.strictObject({
  scheduledAt: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value))
    .refine((date) => date.getTime() > Date.now(), {
      message: 'Must be in the future',
    }),
});
export type ScheduleBookingInput = z.infer<typeof scheduleBookingSchema>;

/** BOOK-10 (v1.3): both fields optional for both types; the body may be `{}` or missing. */
export const deliverBookingSchema = optionalBody(
  z.strictObject({
    note: z.string().trim().max(1000).optional(),
    links: z
      .array(
        z
          .url({ protocol: /^https$/, error: 'Must be an https:// link' })
          .max(500),
      )
      .max(5)
      .optional(),
  }),
);
export type DeliverBookingInput = z.infer<typeof deliverBookingSchema>;

export const requestChangesSchema = z.strictObject({
  note: z.string().trim().min(10).max(1000),
});
export type RequestChangesInput = z.infer<typeof requestChangesSchema>;
