import type { User } from './user.entity.js';

/**
 * The OpenAPI `UserSummary`: the small public card of a member (service cards,
 * matches, booking other party). Never contains email or phone.
 */
export interface UserSummary {
  id: string;
  fullName: string;
  photoUrl: string | null;
  ratingAvg: number;
  ratingCount: number;
  /** An admin approved the member's verified badge (SRS 5.8, VER-04). */
  hasVerifiedBadge: boolean;
}

/** One place that decides `hasVerifiedBadge`, for every response that shows a member. */
export function hasVerifiedBadge(user: Pick<User, 'verifiedBadgeAt'>): boolean {
  return user.verifiedBadgeAt !== null;
}

export function toUserSummary(
  user: Pick<
    User,
    | 'id'
    | 'fullName'
    | 'photoUrl'
    | 'ratingAvg'
    | 'ratingCount'
    | 'verifiedBadgeAt'
  >,
): UserSummary {
  return {
    id: user.id,
    fullName: user.fullName,
    photoUrl: user.photoUrl,
    ratingAvg: user.ratingAvg,
    ratingCount: user.ratingCount,
    hasVerifiedBadge: hasVerifiedBadge(user),
  };
}

/** OpenAPI AdminPerson: the member card plus contact details, for admins only. */
export interface AdminPerson extends UserSummary {
  email: string;
  phone: string | null;
}

export function toAdminPerson(user: User): AdminPerson {
  return { ...toUserSummary(user), email: user.email, phone: user.phone };
}
