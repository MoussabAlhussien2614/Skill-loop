import type { DataSourceOptions } from 'typeorm';
import { entities } from './entities.js';
import { migrations } from './migrations/index.js';

/**
 * Connection options shared by the Nest app (app.module.ts) and the
 * TypeORM CLI (data-source.ts), so migrations run against the same database.
 * Entities and migrations are imported, not globbed, so this works the same
 * in development, production, tests and the CLI.
 */
export function databaseOptions(url: string) {
  return {
    type: 'postgres',
    url,
    entities,
    migrations,
    // Never true against a database whose data you care about: it can drop
    // columns and data. Change the schema with migrations instead.
    synchronize: false,
    // Migrations run once per release, before the new version starts
    // (`npm run migration:run`), never on app boot: several instances
    // starting together would race to apply them.
    migrationsRun: false,
  } satisfies DataSourceOptions;
}
