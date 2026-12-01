import { SettingsService } from './settings.service.js';
import type { Setting } from './setting.entity.js';

/** A SettingsService over an in-memory table. */
function serviceWith(rows: Record<string, unknown>): SettingsService {
  const repo = {
    findOneBy: ({ key }: { key: string }) =>
      Promise.resolve(
        key in rows ? ({ key, value: rows[key] } as Setting) : null,
      ),
  };
  return new SettingsService(repo as never, {} as never);
}

describe('SettingsService', () => {
  const settings = serviceWith({
    welcome_points: 150,
    'services.session_durations': [60, 120],
    'pricing.level_multiplier': {
      BEGINNER: 1,
      INTERMEDIATE: 1.25,
      EXPERT: 1.5,
      extra: 9,
    },
    'bad.list': [60, '120'],
    'empty.list': [],
    'bad.record': { BEGINNER: 1, INTERMEDIATE: '1.25' },
    'not.a.record': [1, 2, 3],
  });
  const LEVELS = ['BEGINNER', 'INTERMEDIATE', 'EXPERT'] as const;

  it('reads a number, and fails loudly when it is missing', async () => {
    expect(await settings.getNumber('welcome_points')).toBe(150);
    await expect(settings.getNumber('missing')).rejects.toThrow(
      '"missing" is missing',
    );
  });

  it('reads a list of numbers', async () => {
    expect(await settings.getNumberList('services.session_durations')).toEqual([
      60, 120,
    ]);
  });

  it.each(['missing', 'bad.list', 'empty.list', 'welcome_points'])(
    'refuses %s as a list of numbers',
    async (key) => {
      await expect(settings.getNumberList(key)).rejects.toThrow(
        'not a list of numbers',
      );
    },
  );

  it('reads a record with exactly the expected keys', async () => {
    expect(
      await settings.getNumberRecord('pricing.level_multiplier', LEVELS),
    ).toEqual({
      BEGINNER: 1,
      INTERMEDIATE: 1.25,
      EXPERT: 1.5,
    });
  });

  it.each(['missing', 'bad.record', 'not.a.record', 'welcome_points'])(
    'refuses %s as a record of numbers',
    async (key) => {
      await expect(settings.getNumberRecord(key, LEVELS)).rejects.toThrow(
        'lacks a number',
      );
    },
  );
});
