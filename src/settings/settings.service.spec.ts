import { SettingsService } from './settings.service.js';

describe('SettingsService', () => {
  const settings = new SettingsService();

  it('returns the SRS 18 (v1.3.1) defaults', async () => {
    expect(await settings.get('welcome_points')).toBe(150);
    expect(await settings.get('gifts.first_service_points')).toBe(80);
    expect(await settings.get('gifts.verified_badge_points')).toBe(100);
    expect(await settings.get('services.session_durations')).toEqual([60, 120]);
    expect(await settings.get('badge.reapply_days')).toBe(7);
    expect(await settings.get('badge.max_links')).toBe(5);
    expect(await settings.get('payments.pending_expiry_minutes')).toBe(60);
    expect(await settings.get('payments.max_per_day')).toBe(5);
  });

  it('hands out copies, so a caller cannot change the defaults', async () => {
    const durations = await settings.get('services.session_durations');
    durations.push(30);
    expect(await settings.get('services.session_durations')).toEqual([60, 120]);
  });
});
