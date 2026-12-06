export const DAY_MS = 24 * 60 * 60 * 1000;
export const TREND_DAYS = 30;

export function dashboardTrendBaseline(now: Date): Date {
  return new Date(now.getTime() - TREND_DAYS * DAY_MS);
}
