const memberPermissions = {
  RESEND_VERIFICATION: 'account:resend-verification',
  LOGOUT: 'session:revoke-own',
  CHANGE_PASSWORD: 'account:change-password',
  PROFILE_READ: 'profile:read-own',
  PROFILE_UPDATE: 'profile:update-own',
  PROFILE_PHOTO_UPDATE: 'profile-photo:update-own',
  PROFILE_PHOTO_DELETE: 'profile-photo:delete-own',
  LINK_READ: 'profile-link:read-own',
  LINK_CREATE: 'profile-link:create',
  LINK_UPDATE: 'profile-link:update-own',
  LINK_DELETE: 'profile-link:delete-own',
  PROFILE_CATEGORY_READ: 'profile-category:read-own',
  PROFILE_CATEGORY_CREATE: 'profile-category:create',
  PROFILE_CATEGORY_DELETE: 'profile-category:delete-own',
  SERVICE_READ: 'service:read-own',
  SERVICE_CREATE: 'service:create',
  SERVICE_UPDATE: 'service:update-own',
  SERVICE_CHANGE_STATUS: 'service:change-own-status',
  PRICING_QUOTE: 'pricing:quote',
  MATCH_READ: 'match:read-own',
  BOOKING_READ: 'booking:read-own',
  BOOKING_CREATE: 'booking:create',
  BOOKING_ACCEPT: 'booking:accept',
  BOOKING_DECLINE: 'booking:decline',
  BOOKING_CANCEL: 'booking:cancel',
  BOOKING_SCHEDULE: 'booking:schedule',
  BOOKING_DELIVER: 'booking:deliver',
  BOOKING_REQUEST_CHANGES: 'booking:request-changes',
  BOOKING_CONFIRM: 'booking:confirm',
  DISPUTE_OPEN: 'dispute:open',
  DISPUTE_READ: 'dispute:read-own',
  DISPUTE_RESPOND: 'dispute:respond',
  REVIEW_CREATE: 'review:create',
  WALLET_READ: 'wallet:read-own',
  WALLET_TRANSACTIONS_READ: 'wallet-transaction:read-own',
  PAYMENT_CREATE: 'payment:create',
  PAYMENT_READ: 'payment:read-own',
  VERIFICATION_READ: 'verification:read-own',
  VERIFICATION_CREATE: 'verification:create',
  NOTIFICATION_READ: 'notification:read-own',
  NOTIFICATION_COUNT: 'notification:count-unread',
  NOTIFICATION_MARK_READ: 'notification:mark-read',
  NOTIFICATION_MARK_ALL_READ: 'notification:mark-all-read',
} as const;

const adminPermissions = {
  DASHBOARD_READ: 'admin-dashboard:read',
  MEMBER_READ: 'member:read',
  MEMBER_SUSPEND: 'member:suspend',
  MEMBER_UNSUSPEND: 'member:unsuspend',
  MEMBER_ADJUST_POINTS: 'member:adjust-points',
  MEMBER_REMOVE_BADGE: 'member:remove-badge',
  CATEGORY_READ_ANY: 'category:read-any',
  CATEGORY_CREATE: 'category:create',
  CATEGORY_UPDATE: 'category:update',
  SUGGESTION_READ: 'category-suggestion:read',
  SUGGESTION_APPROVE: 'category-suggestion:approve',
  SUGGESTION_MERGE: 'category-suggestion:merge',
  SUGGESTION_REJECT: 'category-suggestion:reject',
  BOOKING_READ_ANY: 'booking:read-any',
  DISPUTE_READ_ANY: 'dispute:read-any',
  DISPUTE_RESOLVE: 'dispute:resolve',
  REVIEW_MODERATE: 'review:moderate',
  SERVICE_READ_ANY: 'service:read-any',
  SERVICE_ARCHIVE_ANY: 'service:archive-any',
  PAYMENT_READ_ANY: 'payment:read-any',
  PACKAGE_READ_ANY: 'point-package:read-any',
  PACKAGE_CREATE: 'point-package:create',
  PACKAGE_UPDATE: 'point-package:update',
  SETTINGS_READ: 'settings:read',
  SETTINGS_UPDATE: 'settings:update',
  VERIFICATION_READ_ANY: 'verification:read-any',
  VERIFICATION_APPROVE: 'verification:approve',
  VERIFICATION_REJECT: 'verification:reject',
} as const;

export const Permission = { ...memberPermissions, ...adminPermissions } as const;
export type Permission = (typeof Permission)[keyof typeof Permission];

export const DEFAULT_ROLE = 'USER';
export const USER_ROLES = [DEFAULT_ROLE, 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

const memberGrants = Object.values(memberPermissions);
const roleGrants: ReadonlyMap<UserRole, ReadonlySet<Permission>> = new Map([
  ['USER', new Set<Permission>(memberGrants)],
  ['ADMIN', new Set<Permission>([...memberGrants, ...Object.values(adminPermissions)])],
]);

export function hasPermissions(role: UserRole, required: readonly Permission[]): boolean {
  const granted = roleGrants.get(role);
  return granted !== undefined && required.every((permission) => granted.has(permission));
}
