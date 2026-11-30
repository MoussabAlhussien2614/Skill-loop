import { randomUUID } from 'node:crypto';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { databaseOptions } from '../../src/database/database.options.js';
import { User } from '../../src/users/user.entity.js';

/** Refuses to run against anything but a *_test database: the tests empty its tables. */
export function assertTestDatabase(url: string | undefined): string {
  if (!url) throw new Error('DATABASE_URL is not set (see .env.test)');
  const name = new URL(url).pathname.slice(1);
  if (!name.endsWith('_test')) {
    throw new Error(
      `Refusing to run e2e tests against "${name}": the database name must end in _test`,
    );
  }
  return url;
}

/** The TypeORM connection to the test database, for Test.createTestingModule imports. */
export function testDatabaseModule() {
  return TypeOrmModule.forRoot(
    databaseOptions(assertTestDatabase(process.env.DATABASE_URL)),
  );
}

/** Seed tables the migrations fill and the tests read, never emptied. */
const SEEDED_TABLES = [
  'migrations',
  'categories',
  'point_packages',
  'settings',
];

/**
 * Empties every table except the seeded ones. `settings.updated_by` points at
 * `users`, so TRUNCATE ... CASCADE empties `settings` too: its rows are saved
 * first and put back (without the admin, who is gone).
 */
export async function resetDatabase(dataSource: DataSource): Promise<void> {
  const rows = (await dataSource.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT (tablename = ANY($1))`,
    [SEEDED_TABLES],
  )) as Array<{ tablename: string }>;
  if (rows.length === 0) return;
  await dataSource.transaction(async (manager) => {
    const settings = (await manager.query(
      `SELECT "key", "value", "description" FROM "settings"`,
    )) as Array<{ key: string; value: unknown; description: string }>;
    await manager.query(
      `TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(', ')} CASCADE`,
    );
    for (const s of settings) {
      await manager.query(
        `INSERT INTO "settings" ("key", "value", "description") VALUES ($1, $2::jsonb, $3)`,
        [s.key, JSON.stringify(s.value), s.description],
      );
    }
  });
}

let phoneCounter = 0;

/** A unique E.164-looking phone for a test user. */
export function newPhone(): string {
  phoneCounter += 1;
  return `+9627${String(Date.now() % 1e6).padStart(6, '0')}${String(phoneCounter).padStart(2, '0')}`.slice(
    0,
    16,
  );
}

/** Inserts a member. Defaults: verified email, a phone, no points. */
export async function insertUser(
  dataSource: DataSource,
  overrides: Partial<User> = {},
): Promise<User> {
  const repo = dataSource.getRepository(User);
  return repo.save(
    repo.create({
      fullName: 'Test Member',
      email: `member-${randomUUID()}@example.com`,
      phone: newPhone(),
      emailVerifiedAt: new Date(),
      language: 'en',
      ...overrides,
    }),
  );
}

export async function reloadUser(
  dataSource: DataSource,
  id: string,
): Promise<User> {
  return dataSource.getRepository(User).findOneByOrFail({ id });
}
