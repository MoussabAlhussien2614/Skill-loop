import { toAdminPerson, type AdminPerson } from '../users/user-summary.js';
import type { Payment, PaymentStatus } from './payment.entity.js';
import type { PointPackage } from './point-package.entity.js';

/** OpenAPI PointPackage (public). */
export interface PointPackageResponse {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  points: number;
  priceCents: number;
  currency: string;
  sortOrder: number;
}

/** OpenAPI AdminPointPackage. */
export interface AdminPointPackageResponse extends PointPackageResponse {
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** OpenAPI Payment (what the member sees). */
export interface PaymentResponse {
  id: string;
  status: PaymentStatus;
  package: PointPackageResponse;
  points: number;
  priceCents: number;
  currency: string;
  returnTo: string | null;
  failureReason: string | null;
  expiresAt: Date;
  paidAt: Date | null;
  failedAt: Date | null;
  createdAt: Date;
}

/** OpenAPI AdminPayment (ADM-13). */
export interface AdminPaymentResponse extends PaymentResponse {
  user: AdminPerson;
  gateway: string;
  gatewayReference: string | null;
  termsAcceptedAt: Date;
  gatewayPayload: Record<string, unknown> | null;
}

export interface CreatePaymentResponse {
  payment: PaymentResponse;
  checkoutUrl: string;
}

export function toPointPackageResponse(
  pkg: PointPackage,
): PointPackageResponse {
  return {
    id: pkg.id,
    code: pkg.code,
    nameAr: pkg.nameAr,
    nameEn: pkg.nameEn,
    points: pkg.points,
    priceCents: pkg.priceCents,
    currency: pkg.currency,
    sortOrder: pkg.sortOrder,
  };
}

export function toAdminPointPackageResponse(
  pkg: PointPackage,
): AdminPointPackageResponse {
  return {
    ...toPointPackageResponse(pkg),
    isActive: pkg.isActive,
    createdAt: pkg.createdAt,
    updatedAt: pkg.updatedAt,
  };
}

/** Needs the `package` relation. The money fields are the payment's own snapshot. */
export function toPaymentResponse(payment: Payment): PaymentResponse {
  if (!payment.package)
    throw new Error('toPaymentResponse needs the package relation');
  return {
    id: payment.id,
    status: payment.status,
    package: toPointPackageResponse(payment.package),
    points: payment.points,
    priceCents: payment.priceCents,
    currency: payment.currency,
    returnTo: payment.returnTo,
    failureReason: payment.failureReason,
    expiresAt: payment.expiresAt,
    paidAt: payment.paidAt,
    failedAt: payment.failedAt,
    createdAt: payment.createdAt,
  };
}

/** Needs the `package` and `user` relations. */
export function toAdminPaymentResponse(payment: Payment): AdminPaymentResponse {
  if (!payment.user)
    throw new Error('toAdminPaymentResponse needs the user relation');
  return {
    ...toPaymentResponse(payment),
    user: toAdminPerson(payment.user),
    gateway: payment.gateway,
    gatewayReference: payment.gatewayReference,
    termsAcceptedAt: payment.termsAcceptedAt,
    gatewayPayload: payment.gatewayPayload,
  };
}
