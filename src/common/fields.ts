import { z } from 'zod';

/** E.164, like +962791234567. */
export const phoneField = z.string().regex(/^\+[1-9]\d{7,14}$/, {
  error: 'Phone must be in international format, like +962791234567',
});