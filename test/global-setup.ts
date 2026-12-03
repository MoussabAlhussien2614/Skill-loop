import dataSource from '../src/database/data-source.js';
import { assertTestDatabase } from './helpers/test-db.js';

/**
 * The app no longer applies migrations when it starts, so bring the e2e
 * database up to date once, before any test file runs.
 */
export default async function setup() {
  assertTestDatabase(process.env.DATABASE_URL);
  await dataSource.initialize();
  try {
    await dataSource.runMigrations();
  } finally {
    await dataSource.destroy();
  }
}
