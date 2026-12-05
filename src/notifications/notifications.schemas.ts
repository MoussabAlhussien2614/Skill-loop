import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';

export const listNotificationsSchema = z.strictObject({
  ...pageQuerySchema.shape,
  status: z.enum(['all', 'unread']).default('all'),
});

export type ListNotificationsQuery = z.infer<typeof listNotificationsSchema>;
