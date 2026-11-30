import {
  toAdminPerson,
  toUserSummary,
  type AdminPerson,
  type UserSummary,
} from '../users/user-summary.js';
import type {
  VerificationLink,
  VerificationRequest,
  VerificationStatus,
} from './verification-request.entity.js';

/** OpenAPI VerificationRequest (what the member sees). */
export interface VerificationRequestResponse {
  id: string;
  status: VerificationStatus;
  links: VerificationLink[];
  note: string | null;
  reviewReason: string | null;
  reviewedAt: Date | null;
  revokedReason: string | null;
  revokedAt: Date | null;
  createdAt: Date;
}

/** OpenAPI MyVerification (VER-08). */
export interface MyVerificationResponse {
  hasVerifiedBadge: boolean;
  latestRequest: VerificationRequestResponse | null;
  /** When a new request is allowed. Null = allowed now, or pending, or badge active. */
  canRequestAt: Date | null;
}

/** OpenAPI AdminVerificationRequest (ADM-12). */
export interface AdminVerificationRequestResponse extends VerificationRequestResponse {
  user: AdminPerson;
  reviewedBy: UserSummary | null;
  revokedBy: UserSummary | null;
}

export function toVerificationRequestResponse(
  request: VerificationRequest,
): VerificationRequestResponse {
  return {
    id: request.id,
    status: request.status,
    links: request.links,
    note: request.note,
    reviewReason: request.reviewReason,
    reviewedAt: request.reviewedAt,
    revokedReason: request.revokedReason,
    revokedAt: request.revokedAt,
    createdAt: request.createdAt,
  };
}

/** Needs the `user`, `reviewer` and `revoker` relations loaded. */
export function toAdminVerificationRequestResponse(
  request: VerificationRequest,
): AdminVerificationRequestResponse {
  if (!request.user)
    throw new Error(
      'toAdminVerificationRequestResponse needs the user relation',
    );
  return {
    ...toVerificationRequestResponse(request),
    user: toAdminPerson(request.user),
    reviewedBy: request.reviewer ? toUserSummary(request.reviewer) : null,
    revokedBy: request.revoker ? toUserSummary(request.revoker) : null,
  };
}
