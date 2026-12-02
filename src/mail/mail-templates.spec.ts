import {
  badgeApprovedContent,
  badgeRejectedContent,
  escapeHtml,
  paymentFailedContent,
  paymentReceiptContent,
  simulatedPaymentLine,
  verifyEmailContent,
} from './mail-templates.js';

describe('mail templates', () => {
  it('escapes the user name in html', () => {
    const { html } = verifyEmailContent(
      'en',
      '<script>x</script>',
      'https://app.test/v?token=1',
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('uses rtl for Arabic and ltr for English', () => {
    expect(verifyEmailContent('ar', 'سارة', 'https://x').html).toContain(
      'dir="rtl"',
    );
    expect(verifyEmailContent('en', 'Sara', 'https://x').html).toContain(
      'dir="ltr"',
    );
  });

  it('puts the link in both html and text', () => {
    const content = verifyEmailContent(
      'en',
      'Sara',
      'https://app.test/v?token=1',
    );
    expect(content.html).toContain('https://app.test/v?token=1');
    expect(content.text).toContain('https://app.test/v?token=1');
  });

  it('escapes special characters', () => {
    expect(escapeHtml(`a&b"c'`)).toBe('a&amp;b&quot;c&#39;');
  });
});

describe('notice templates (points, badge, payments)', () => {
  const canRequestAt = new Date('2026-12-06T10:00:00Z');

  it('escapes an admin reason in the HTML but keeps it readable in the text', () => {
    const content = badgeRejectedContent(
      'en',
      'Sara',
      '<b>fake</b> links',
      canRequestAt,
      'https://app.test/verification',
    );
    expect(content.html).toContain('&lt;b&gt;fake&lt;/b&gt; links');
    expect(content.html).not.toContain('<b>fake</b>');
    expect(content.text).toContain('Reason: <b>fake</b> links');
    expect(content.text).toContain('You can send a new request on 2026-12-06.');
  });

  it('writes Arabic right to left', () => {
    const content = paymentReceiptContent(
      'ar',
      'سارة',
      {
        packageName: 'باقة البداية',
        points: 220,
        priceCents: 2000,
        currency: 'USD',
        paidAt: canRequestAt,
        reference: 'fake_1',
        simulated: false,
      },
      'https://app.test/wallet',
    );
    expect(content.html).toContain('dir="rtl"');
    expect(content.text).toContain('المبلغ: 20.00 USD');
    expect(content.text).not.toContain(simulatedPaymentLine('ar'));
  });

  it('says a simulated payment charged no money, in the receipt and the failure email', () => {
    const receipt = {
      packageName: 'Starter',
      points: 220,
      priceCents: 2000,
      currency: 'USD',
      paidAt: canRequestAt,
      reference: 'fake_1',
      simulated: true,
    };
    for (const lang of ['ar', 'en'] as const) {
      const line = simulatedPaymentLine(lang);
      expect(
        paymentReceiptContent(lang, 'Sara', receipt, 'https://app.test/wallet')
          .text,
      ).toContain(line);
      expect(
        paymentFailedContent(
          lang,
          'Sara',
          'Declined',
          'https://app.test/wallet',
          true,
        ).text,
      ).toContain(line);
      expect(
        paymentFailedContent(
          lang,
          'Sara',
          'Declined',
          'https://app.test/wallet',
        ).text,
      ).not.toContain(line);
    }
    expect(simulatedPaymentLine('en')).toBe(
      'This was a simulated payment: no real money was charged.',
    );
  });

  it('mentions the badge bonus only when there is one', () => {
    expect(
      badgeApprovedContent('en', 'Sara', 100, 'https://app.test/me').text,
    ).toContain('100 gift points');
    expect(
      badgeApprovedContent('en', 'Sara', 0, 'https://app.test/me').text,
    ).not.toContain('gift points');
  });
});
