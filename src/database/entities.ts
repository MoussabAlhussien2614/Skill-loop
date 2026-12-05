import { AdminAction } from '../admin-actions/admin-action.entity.js';
import { EmailToken } from '../auth/email-token.entity.js';
import { BookingEvent } from '../bookings/booking-event.entity.js';
import { Booking } from '../bookings/booking.entity.js';
import { RefreshToken } from '../auth/refresh-token.entity.js';
import { CategorySuggestion } from '../categories/category-suggestion.entity.js';
import { Category } from '../categories/category.entity.js';
import { Dispute } from '../disputes/dispute.entity.js';
import { Payment } from '../payments/payment.entity.js';
import { PointPackage } from '../payments/point-package.entity.js';
import { Review } from '../reviews/review.entity.js';
import { Service } from '../services/service.entity.js';
import { Setting } from '../settings/setting.entity.js';
import { User } from '../users/user.entity.js';
import { VerificationRequest } from '../verification/verification-request.entity.js';
import { GiftGrant } from '../wallet/gift-grant.entity.js';
import { WalletTransaction } from '../wallet/wallet-transaction.entity.js';
import { UserCategory } from '../profile/user-category.entity.js';
import { UserLink } from '../profile/user-link.entity.js';
import { Notification } from '../notifications/notification.entity.js';

export const entities: Array<new () => object> = [
  User,
  RefreshToken,
  EmailToken,
  GiftGrant,
  WalletTransaction,
  Category,
  Setting,
  VerificationRequest,
  PointPackage,
  Payment,
  CategorySuggestion,
  Service,
  Booking,
  BookingEvent,
  Dispute,
  Review,
  AdminAction,
  UserCategory,
  UserLink,
  Notification,
];
