/**
 * How dates appear in emails. The API always sends ISO 8601 in UTC (SRS 16);
 * an email is read by a person, so it shows the time in one configured zone
 * (`MAIL_TIME_ZONE`, an IANA name such as `Asia/Amman`; `UTC` by default),
 * with the zone written next to it so nobody has to guess.
 */

/** True when `timeZone` is an IANA zone name this runtime knows. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export class MailDates {
  private readonly parts: Intl.DateTimeFormat;

  constructor(readonly timeZone = 'UTC') {
    if (!isValidTimeZone(timeZone)) {
      throw new Error(`Unknown time zone "${timeZone}"`);
    }
    // Latin digits and a fixed shape in both languages, like the points in the templates.
    this.parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  }

  /** "2026-12-02 20:00 Asia/Amman" */
  dateTime(date: Date): string {
    const p = this.pick(date);
    return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} ${this.timeZone}`;
  }

  /** "2026-12-06": the calendar day in the zone. */
  date(date: Date): string {
    const p = this.pick(date);
    return `${p.year}-${p.month}-${p.day}`;
  }

  private pick(
    date: Date,
  ): Record<'year' | 'month' | 'day' | 'hour' | 'minute', string> {
    const out = { year: '', month: '', day: '', hour: '', minute: '' };
    for (const part of this.parts.formatToParts(date)) {
      if (part.type in out) out[part.type as keyof typeof out] = part.value;
    }
    return out;
  }
}

/** The default when a template is called without a configured formatter (tests). */
export const UTC_DATES = new MailDates('UTC');
