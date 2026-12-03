import { isValidTimeZone, MailDates } from './mail-dates.js';

describe('MailDates (MAIL_TIME_ZONE)', () => {
  const at = new Date('2026-12-02T22:30:00Z');

  it('writes UTC by default, with the zone named', () => {
    const dates = new MailDates();
    expect(dates.dateTime(at)).toBe('2026-12-02 22:30 UTC');
    expect(dates.date(at)).toBe('2026-12-02');
  });

  it('converts to the configured zone, including the calendar day', () => {
    const amman = new MailDates('Asia/Amman'); // UTC+3
    expect(amman.dateTime(at)).toBe('2026-12-03 01:30 Asia/Amman');
    expect(amman.date(at)).toBe('2026-12-03');
  });

  it('uses 24-hour time with leading zeros', () => {
    expect(new MailDates().dateTime(new Date('2026-01-05T00:05:00Z'))).toBe(
      '2026-01-05 00:05 UTC',
    );
  });

  it('refuses an unknown zone', () => {
    expect(isValidTimeZone('Asia/Amman')).toBe(true);
    expect(isValidTimeZone('Mars/Base')).toBe(false);
    expect(() => new MailDates('Mars/Base')).toThrow('Unknown time zone');
  });
});
