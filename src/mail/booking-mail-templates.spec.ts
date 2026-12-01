import {
  bookingAcceptedContent,
  bookingCancelledBySuspensionContent,
  bookingCancelledContent,
  bookingCompletedContent,
  bookingRequestedContent,
  sessionReminderContent,
} from './booking-mail-templates.js';
import { MailDates } from './mail-dates.js';

const booking = { serviceTitle: 'Logo <b>design</b>', pricePoints: 155 };
const URL = 'https://app.test/bookings/b1';

describe('booking emails (SRS 13.2)', () => {
  it('writes each email in the member language with a button to the booking (NOTIF-01, NOTIF-02)', () => {
    const en = bookingRequestedContent('en', 'Reem', booking, 'Samer', 48, URL);
    const ar = bookingRequestedContent('ar', 'ريم', booking, 'سامر', 48, URL);

    expect(en.subject).toBe('New booking request: Logo <b>design</b>');
    expect(en.text).toContain(
      'Samer booked your service "Logo <b>design</b>" for 155 points.',
    );
    expect(en.text).toContain('within 48 hours');
    expect(en.html).toContain(`href="${URL}"`);
    expect(ar.html).toContain('dir="rtl"');
    expect(ar.text).toContain('155 نقطة');
  });

  it('escapes user text in the HTML part', () => {
    const content = bookingRequestedContent(
      'en',
      'Reem',
      booking,
      '<script>x</script>',
      48,
      URL,
    );

    expect(content.html).not.toContain('<script>');
    expect(content.html).toContain('&lt;script&gt;');
    expect(content.html).toContain('Logo &lt;b&gt;design&lt;/b&gt;');
  });

  it('shows the due date only for deliverables when accepted', () => {
    const due = new Date('2026-12-06T10:30:00Z');
    expect(
      bookingAcceptedContent('en', 'Samer', booking, 'Reem', due, URL).text,
    ).toContain('You will receive it by 2026-12-06 10:30 UTC.');
    expect(
      bookingAcceptedContent('en', 'Samer', booking, 'Reem', null, URL).text,
    ).not.toContain('receive it by');
  });

  it('tells apart a cancel by the other side and the automatic one, and mentions the refund to the receiver', () => {
    const byProvider = bookingCancelledContent(
      'en',
      'Samer',
      booking,
      'Reem',
      true,
      'No time',
      URL,
    );
    expect(byProvider.text).toContain('Reem cancelled the booking');
    expect(byProvider.text).toContain('Reason: No time');
    expect(byProvider.text).toContain('155 points are back');

    const automatic = bookingCancelledContent(
      'en',
      'Samer',
      booking,
      null,
      true,
      null,
      URL,
    );
    expect(automatic.text).toContain('cancelled automatically');

    const toProvider = bookingCancelledContent(
      'en',
      'Reem',
      booking,
      'Samer',
      false,
      null,
      URL,
    );
    expect(toProvider.text).not.toContain('points are back');
  });

  it('completed: the provider earned, the receiver paid', () => {
    expect(
      bookingCompletedContent('en', 'Reem', booking, 'PROVIDER', URL).text,
    ).toContain('We added 155 points');
    expect(
      bookingCompletedContent('en', 'Samer', booking, 'RECEIVER', URL).text,
    ).toContain('155 points were paid to the provider');
  });

  it('reminder shows the agreed date in the configured zone (UTC by default)', () => {
    const when = new Date('2026-12-02T17:00:00Z');
    expect(
      sessionReminderContent('en', 'Samer', booking, 'Reem', when, URL).text,
    ).toContain('with Reem is on 2026-12-02 17:00 UTC');
    expect(
      sessionReminderContent(
        'en',
        'Samer',
        booking,
        'Reem',
        when,
        URL,
        new MailDates('Asia/Amman'),
      ).text,
    ).toContain('with Reem is on 2026-12-02 20:00 Asia/Amman');
  });

  it('cancelled by a suspension (SRS 9.5): the reason, and the refund for the receiver only', () => {
    const receiver = bookingCancelledBySuspensionContent(
      'en',
      'Samer',
      booking,
      true,
      URL,
    );
    expect(receiver.subject).toBe('Booking cancelled');
    expect(receiver.text).toContain(
      "because the other member's account was suspended",
    );
    expect(receiver.text).toContain('155 points are back');

    const provider = bookingCancelledBySuspensionContent(
      'ar',
      'ريم',
      booking,
      false,
      URL,
    );
    expect(provider.text).toContain('لأن حساب الطرف الآخر أُوقف');
    expect(provider.text).not.toContain('155');
    expect(provider.html).toContain('Logo &lt;b&gt;design&lt;/b&gt;');
  });
});
