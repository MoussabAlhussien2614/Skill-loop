import { hasVerifiedBadge } from '../users/user-summary.js';
import type { User } from '../users/user.entity.js';
import type { WalletTransactionResponse } from '../wallet/wallet-history.service.js';

/** OpenAPI `AdminUserListItem`: the admin's row for a member. */
export interface AdminUserListItemResponse {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: User['role'];
  status: User['status'];
  emailVerified: boolean;
  pointsAvailable: number;
  pointsHeld: number;
  hasVerifiedBadge: boolean;
  ratingAvg: number;
  createdAt: Date;
  lastLoginAt: Date | null;
}

/** OpenAPI `AdminUserDetails`: the row plus profile, counters and the last 20 transactions. */
export interface AdminUserDetailsResponse extends AdminUserListItemResponse {
  photoUrl: string | null;
  bio: string | null;
  city: string | null;
  suspendedReason: string | null;
  suspendedAt: Date | null;
  completedBookingsCount: number;
  activeServicesCount: number;
  bookingsAsReceiverCount: number;
  bookingsAsProviderCount: number;
  recentTransactions: WalletTransactionResponse[];
}

/** What the other modules count for the details. */
export interface AdminUserCounters {
  activeServicesCount: number;
  bookingsAsReceiverCount: number;
  bookingsAsProviderCount: number;
  recentTransactions: WalletTransactionResponse[];
}

export function toAdminUserListItem(user: User): AdminUserListItemResponse {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    phone: user.phone,
    role: user.role,
    status: user.status,
    emailVerified: user.emailVerifiedAt !== null,
    pointsAvailable: user.pointsAvailable,
    pointsHeld: user.pointsHeld,
    hasVerifiedBadge: hasVerifiedBadge(user),
    ratingAvg: user.ratingAvg,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
  };
}

export function toAdminUserDetails(
  user: User,
  counters: AdminUserCounters,
): AdminUserDetailsResponse {
  return {
    ...toAdminUserListItem(user),
    photoUrl: user.photoUrl,
    bio: user.bio,
    city: user.city,
    suspendedReason: user.suspendedReason,
    suspendedAt: user.suspendedAt,
    completedBookingsCount: user.completedBookingsCount,
    ...counters,
  };
}
