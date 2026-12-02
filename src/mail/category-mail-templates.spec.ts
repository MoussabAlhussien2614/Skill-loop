import { suggestionDecidedContent } from './category-mail-templates.js';

const INFO = {
  suggestionName: 'Calligraphy <b>',
  categoryNameAr: 'الخط العربي',
  categoryNameEn: 'Calligraphy',
  moved: 'SERVICES' as const,
};

describe('suggestionDecidedContent (SRS 13.2)', () => {
  it('approved, in English: the new category, prices unchanged', () => {
    const mail = suggestionDecidedContent(
      'en',
      'Samer',
      { ...INFO, decision: 'APPROVED' },
      'https://app.test/me/services',
    );
    expect(mail.subject).toBe('Your category suggestion was accepted');
    expect(mail.text).toContain('It is now a new category: Calligraphy.');
    expect(mail.text).toContain('their prices stay the same');
    expect(mail.text).toContain('https://app.test/me/services');
  });

  it('merged, in Arabic: the Arabic category name', () => {
    const mail = suggestionDecidedContent(
      'ar',
      'ريم',
      { ...INFO, decision: 'MERGED' },
      'https://app.test/me/services',
    );
    expect(mail.text).toContain('التصنيف الموجود: الخط العربي');
    expect(mail.html).toContain('dir="rtl"');
  });

  it('says what moved: the profile only (button to the profile), or both', () => {
    const profile = suggestionDecidedContent(
      'en',
      'Lina',
      { ...INFO, decision: 'MERGED', moved: 'PROFILE' },
      'https://app.test/me',
    );
    expect(profile.text).toContain(
      'Your profile now shows it instead of "Other".',
    );
    expect(profile.text).not.toContain('services');
    expect(profile.html).toContain('My profile');

    const both = suggestionDecidedContent(
      'ar',
      'ريم',
      { ...INFO, decision: 'APPROVED', moved: 'BOTH' },
      'https://app.test/me/services',
    );
    expect(both.text).toContain('نقلنا خدماتك إليه');
    expect(both.text).toContain('ملفك الشخصي');
    expect(both.html).toContain('خدماتي');
  });

  it('escapes what members typed', () => {
    const mail = suggestionDecidedContent(
      'en',
      'Samer',
      { ...INFO, decision: 'APPROVED' },
      'https://app.test/me/services',
    );
    expect(mail.html).toContain('Calligraphy &lt;b&gt;');
    expect(mail.html).not.toContain('<b>');
  });
});
