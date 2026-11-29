import { escapeHtml, verifyEmailContent } from './mail-templates.js';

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
