import { z } from 'zod';

export const registerSchema = z
  .strictObject({
    fullName: z.string().trim().min(3).max(100),
    email: z
      .email()
      .max(255)
      .transform((value) => value.toLowerCase()), // stored lowercase (AUTH-01)
    phone: z.string().regex(/^\+[1-9]\d{7,14}$/, { error: 'Phone must be in international format, like +962791234567' }),
    password: z
      .string()
      .min(8)
      .max(64)
      .regex(/[A-Za-z]/, { error: 'Password needs at least one letter' })
      .regex(/\d/, { error: 'Password needs at least one number' }),
    passwordConfirmation: z.string(),
  })
  .refine((body) => body.password === body.passwordConfirmation, {
    path: ['passwordConfirmation'],
    error: 'Passwords do not match',
  });
export type RegisterInput = z.infer<typeof registerSchema>;

export const verifyEmailSchema = z.strictObject({ token: z.string().min(1).max(200) });
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;