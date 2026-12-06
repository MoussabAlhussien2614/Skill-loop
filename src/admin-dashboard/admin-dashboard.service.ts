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
import { dashboardTrendBaseline, DAY_MS, TREND_DAYS } from './dashboard-window.js';

interface MonthAndTotal {
  thisMonth: number;
  total: number;
}

type TrendMetric =
  | 'activeMembers30d'
  | 'completionRate'
  | 'newBookings7d'
  | 'pointsInCirculation'
  | 'pointsPerActiveMember'
  | 'openDisputes';

type Sentiment = 'good' | 'bad' | 'neutral';

interface DashboardTrend {
  changePercent: number;
  sentiment: Sentiment;
  points: Array<{ date: string; value: number }>;
}

interface MetricHistory {
  current: number;
  values: readonly (number | null)[];
  increase: Sentiment;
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
  completionRate: number;
  newBookings7d: number;
  trends: Partial<Record<TrendMetric, DashboardTrend>>;
}

/** The inflation indicator (SRS 3.6): 2 decimals, 0 when nobody was active. */
export function pointsPerActiveMember(points: number, active: number): number {
  return active === 0 ? 0 : Math.round((points / active) * 100) / 100;
}

type TerminalCounts = Pick<
  Record<BookingStatus, number>,
  'COMPLETED' | 'CANCELLED' | 'RESOLVED'
>;

function completionRate({
  COMPLETED,
  CANCELLED,
  RESOLVED,
}: TerminalCounts): number {
  const total = COMPLETED + CANCELLED + RESOLVED;
  return total === 0 ? 0 : Math.round((100 * COMPLETED) / total);
}

/** Index 0 is the comparison baseline. Later cutoffs are the 30 chart dates. */
function trendCutoffs(now: Date) {
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const baseline = dashboardTrendBaseline(now);
  const midnights = Array.from(
    { length: TREND_DAYS - 1 },
    (_, index) => new Date(today - (TREND_DAYS - 2 - index) * DAY_MS),
  );
  // PostgreSQL cutoffs are exclusive. Include an exact `now` or baseline by advancing 1 µs.
  const after = (date: Date) => date.toISOString().replace(/Z$/, '001Z');
  return {
    anchors: [baseline, ...midnights, now],
    ends: [
      after(baseline),
      ...midnights.map((date) => date.toISOString()),
      after(now),
    ],
    dates: [
      ...midnights.map((date) =>
        new Date(date.getTime() - DAY_MS).toISOString().slice(0, 10),
      ),
      now.toISOString().slice(0, 10),
    ],
  };
}

function dashboardTrend(
  dates: readonly string[],
  metric: MetricHistory,
): DashboardTrend | undefined {
  const [previous, ...values] = metric.values;
  if (previous == null || (previous === 0 && metric.current !== 0)) return;
  const points = dates.flatMap((date, index) => {
    const value = values[index];
    return value == null ? [] : [{ date, value }];
  });
  if (points.length < 2) return;
  const changePercent =
    previous === 0
      ? 0
      : Number((((metric.current - previous) / previous) * 100).toFixed(2)) ||
        0;
  let sentiment: Sentiment = 'neutral';
  if (changePercent !== 0 && metric.increase !== 'neutral') {
    sentiment =
      changePercent > 0
        ? metric.increase
        : metric.increase === 'good'
          ? 'bad'
          : 'good';
  }
  return { changePercent, sentiment, points };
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
    const { anchors, ends, dates } = trendCutoffs(now);
    const [
      members,
      activeServices,
      bookingsByStatus,
      bookingWindows,
      terminalHistory,
      openDisputes,
      disputeHistory,
      pendingSuggestions,
      pendingVerificationRequests,
      giftPointsGiven,
      sales,
      circulation,
    ] = await Promise.all([
      this.members(),
      this.services.countListed(),
      this.bookings.countByStatus(),
      this.bookings.countCreationWindows(anchors, ends),
      this.bookings.terminalCountsAt(ends),
      this.disputes.countOpen(),
      this.disputes.openCountsAt(ends),
      this.suggestions.countPending(),
      this.verification.countPending(),
      this.gifts.totals(now),
      this.payments.salesTotals(now),
      this.wallet.circulationAt(ends),
    ]);
    const { newBookings: newBookings7d, activeMembers: activeMembers30d } =
      bookingWindows[bookingWindows.length - 1];
    const completedRate = completionRate(bookingsByStatus);
    const pointsPerMember = pointsPerActiveMember(
      circulation.current,
      activeMembers30d,
    );
    const history: Record<TrendMetric, MetricHistory> = {
      activeMembers30d: {
        current: activeMembers30d,
        values: bookingWindows.map(({ activeMembers }) => activeMembers),
        increase: 'good',
      },
      completionRate: {
        current: completedRate,
        values: terminalHistory.map((counts) =>
          counts === null ? null : completionRate(counts),
        ),
        increase: 'good',
      },
      newBookings7d: {
        current: newBookings7d,
        values: bookingWindows.map(({ newBookings }) => newBookings),
        increase: 'good',
      },
      pointsInCirculation: {
        current: circulation.current,
        values: circulation.history,
        increase: 'neutral',
      },
      pointsPerActiveMember: {
        current: pointsPerMember,
        values: circulation.history.map((points, index) =>
          points === null
            ? null
            : pointsPerActiveMember(
                points,
                bookingWindows[index].activeMembers,
              ),
        ),
        increase: 'neutral',
      },
      openDisputes: {
        current: openDisputes,
        values: disputeHistory,
        increase: 'bad',
      },
    };
    const trends: AdminDashboardResponse['trends'] = {};
    for (const metric of Object.keys(history) as TrendMetric[]) {
      const trend = dashboardTrend(dates, history[metric]);
      if (trend) trends[metric] = trend;
    }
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
      pointsInCirculation: circulation.current,
      activeMembers30d,
      pointsPerActiveMember: pointsPerMember,
      completionRate: completedRate,
      newBookings7d,
      trends,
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
