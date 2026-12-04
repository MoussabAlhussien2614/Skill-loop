import { z } from 'zod';
import { phoneField } from '../common/fields.js';

const emailField = z.email().max(255).transform((value) => value.toLowerCase());

const passwordRules = z
  .string()
  .min(8)
  .max(64)
  .regex(/[A-Za-z]/, { error: 'Password needs at least one letter' })
  .regex(/\d/, { error: 'Password needs at least one number' });

export const registerSchema = z
  .strictObject({
    fullName: z.string().trim().min(3).max(100),
    email: emailField,
    phone: phoneField,
    password: passwordRules,
    passwordConfirmation: z.string(),
  })
  .refine((body) => body.password === body.passwordConfirmation, {
    path: ['passwordConfirmation'],
    error: 'Passwords do not match',
  });
export type RegisterInput = z.infer<typeof registerSchema>;

export const verifyEmailSchema = z.strictObject({ token: z.string().min(1).max(200) });
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;

export const loginSchema = z.strictObject({
  email: emailField,
  password: z.string().min(1).max(200), // no strength rules here: do not reveal them at login
});
export type LoginInput = z.infer<typeof loginSchema>;

/** Used by both POST /auth/refresh and POST /auth/logout. */
export const refreshTokenSchema = z.strictObject({ refreshToken: z.string().min(1).max(200) });
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;

export const forgotPasswordSchema = z.strictObject({ email: emailField });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .strictObject({
    token: z.string().min(1).max(200),
    password: passwordRules,
    passwordConfirmation: z.string(),
  })
  .refine((body) => body.password === body.passwordConfirmation, {
    path: ['passwordConfirmation'],
    error: 'Passwords do not match',
  });
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const changePasswordSchema = z
  .strictObject({
    currentPassword: z.string().min(1).max(200),
    newPassword: passwordRules,
    newPasswordConfirmation: z.string(),
    /** This device's refresh token: it stays signed in, every other device is signed out. */
    currentRefreshToken: z.string().min(1).max(200).optional(),
  })
  .refine((body) => body.newPassword === body.newPasswordConfirmation, {
    path: ['newPasswordConfirmation'],
    error: 'Passwords do not match',
  });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;