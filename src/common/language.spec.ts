import { resolveLanguage } from './language.js';

describe('resolveLanguage', () => {
  it('picks English from the first tag', () => {
    expect(resolveLanguage('en-US,en;q=0.9,ar;q=0.8')).toBe('en');
  });
  it('defaults to Arabic', () => {
    expect(resolveLanguage(undefined)).toBe('ar');
    expect(resolveLanguage('fr-FR')).toBe('ar');
  });
});