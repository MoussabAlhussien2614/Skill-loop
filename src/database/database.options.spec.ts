import { databaseOptions } from './database.options.js';

describe('databaseOptions', () => {
  const options = databaseOptions('postgres://user:pass@localhost:5432/app');

  it('never changes the schema when the app starts', () => {
    // Migrations run once, as a release step (`npm run migration:run`),
    // not on every boot: replicas starting together would race on them.
    expect(options).toMatchObject({
      synchronize: false,
      migrationsRun: false,
    });
  });
});
