import { normalizeName, tidyName } from './category-suggestions.service.js';

describe('category suggestion names (SRS 6.3)', () => {
  it('groups the same name typed in different ways', () => {
    expect(normalizeName('Calligraphy')).toBe('calligraphy');
    expect(normalizeName('  calligraphy ')).toBe('calligraphy');
    expect(normalizeName('Arabic   Calligraphy')).toBe('arabic calligraphy');
    expect(normalizeName('Arabic\tCalligraphy\n')).toBe('arabic calligraphy');
  });

  it('keeps Arabic names as they are, apart from spaces', () => {
    expect(normalizeName('  خط   عربي ')).toBe('خط عربي');
  });

  it('shows the name with its case, only tidied', () => {
    expect(tidyName('  Arabic   Calligraphy ')).toBe('Arabic Calligraphy');
  });
});
