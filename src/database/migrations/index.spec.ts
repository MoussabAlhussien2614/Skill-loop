import { readdirSync } from 'node:fs';
import { migrations } from './index.js';

// TypeORM names generated files `<timestamp>-<Name>.ts` and the classes
// inside them `<Name><timestamp>`.
const timestampOfFile = (file: string) => /^(\d+)-/.exec(file)?.[1];
const timestampOfClass = (name: string) => /(\d+)$/.exec(name)?.[1];

describe('migrations registry', () => {
  it('lists every migration file, oldest first', () => {
    const fileTimestamps = readdirSync(import.meta.dirname)
      .filter((file) => /^\d+-.+\.ts$/.test(file) && !file.endsWith('.spec.ts'))
      .map((file) => timestampOfFile(file))
      .sort((a, b) => Number(a) - Number(b));

    const registered = migrations.map((migration) =>
      timestampOfClass(migration.name),
    );

    expect(registered).toEqual(fileTimestamps);
  });
});
