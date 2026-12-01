import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { BookingsService } from '../bookings/bookings.service.js';
import type { BookingStatus } from '../bookings/bookings.constants.js';
import { CategorySuggestionsService } from '../categories/category-suggestions.service.js';
import { AdminDisputesService } from '../disputes/admin-disputes.service.js';
import { PaymentsService } from '../payments/payments.service.js';
import { ServicesService } from '../services/services.service.js';
import { VerificationService } from '../verification/verification.service.js';
import { GiftsService } from '../wallet/gifts.service.js';
import { WalletHistoryService } from '../wallet/wallet-history.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const ACTIVE_WINDOW_DAYS = 30;

interface MonthAndTotal {
  thisMonth: number;
  total: number;
}

/** OpenAPI `AdminDashboard` (ADM-01). */
export interface AdminDashboardResponse {
  members: { total: number; verified: number; suspended: number };
  activeServices: number;
  bookingsByStatus: Record<BookingStatus, number>;
  openDisputes: number;
  pendingSuggestions: number;
  pendingVerificationRequests: number;
  giftPointsGiven: MonthAndTotal;
  pointsSold: MonthAndTotal;
  revenueCents: MonthAndTotal;
  pointsInCirculation: number;
  activeMembers30d: number;
  pointsPerActiveMember: number;
}

/** The inflation indicator (SRS 3.6): 2 decimals, 0 when nobody was active. */
export function pointsPerActiveMember(points: number, active: number): number {
  return active === 0 ? 0 : Math.round((points / active) * 100) / 100;
}

/**
 * The admin dashboard (SRS 14, ADM-01). Owns no table: each number comes
 * from the module that owns it, all at once. "This month" is the UTC
 * calendar month (approved 2026-12-02), like the gift and sales totals.
 */
@Injectable()
export class AdminDashboardService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly services: ServicesService,
    private readonly bookings: BookingsService,
    private readonly disputes: AdminDisputesService,
    private readonly suggestions: CategorySuggestionsService,
    private readonly verification: VerificationService,
    private readonly gifts: GiftsService,
    private readonly payments: PaymentsService,
    private readonly wallet: WalletHistoryService,
  ) {}

  async get(now: Date = new Date()): Promise<AdminDashboardResponse> {
    const since = new Date(now.getTime() - ACTIVE_WINDOW_DAYS * DAY_MS);
    const [
      members,
      activeServices,
      bookingsByStatus,
      activeMembers30d,
      openDisputes,
      pendingSuggestions,
      pendingVerificationRequests,
      giftPointsGiven,
      sales,
      pointsInCirculation,
    ] = await Promise.all([
      this.members(),
      this.services.countListed(),
      this.bookings.countByStatus(),
      this.bookings.countActiveMembers(since),
      this.disputes.countOpen(),
      this.suggestions.countPending(),
      this.verification.countPending(),
      this.gifts.totals(now),
      this.payments.salesTotals(now),
      this.wallet.pointsInCirculation(),
    ]);
    return {
      members,
      activeServices,
      bookingsByStatus,
      openDisputes,
      pendingSuggestions,
      pendingVerificationRequests,
      giftPointsGiven,
      pointsSold: sales.pointsSold,
      revenueCents: sales.revenueCents,
      pointsInCirculation,
      activeMembers30d,
      pointsPerActiveMember: pointsPerActiveMember(
        pointsInCirculation,
        activeMembers30d,
      ),
    };
  }

  /**
   * Members are `role = USER` (admins aren't). "Verified" = email verified
   * and a phone, the SRS "verified member" (the badge has its own number).
   * Read-only on `users`, like the admin members module.
   */
  private async members(): Promise<AdminDashboardResponse['members']> {
    const [row] = (await this.dataSource.query(
      `SELECT count(*)::int AS "total",
              count(*) FILTER (WHERE "email_verified_at" IS NOT NULL AND "phone" IS NOT NULL)::int AS "verified",
              count(*) FILTER (WHERE "status" = 'SUSPENDED')::int AS "suspended"
         FROM "users" WHERE "role" = 'USER'`,
    )) as Array<AdminDashboardResponse['members']>;
    return row;
  }
}
