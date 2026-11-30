import type { User } from './user.entity.js';

/** The `Me` schema of the OpenAPI. The password hash itself never leaves the server. */
export function toMe(user: User) {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    phone: user.phone,
    photoUrl: user.photoUrl,
    bio: user.bio,
    city: user.city,
    language: user.language,
    role: user.role,
    emailVerified: user.emailVerifiedAt !== null,
    needsPhone: user.phone === null,
    // only correct when passwordHash was selected (see UsersService.findForMe)
    hasPassword: (user.passwordHash ?? null) !== null,
    hasVerifiedBadge: user.verifiedBadgeAt !== null,
    pointsAvailable: user.pointsAvailable,
    pointsHeld: user.pointsHeld,
    ratingAvg: user.ratingAvg,
    ratingCount: user.ratingCount,
    completedBookingsCount: user.completedBookingsCount,
    memberSince: user.createdAt.toISOString(),
  };
}

export type Me = ReturnType<typeof toMe>;