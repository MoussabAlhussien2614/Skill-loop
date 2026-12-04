import type { INestApplicationContext } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { FEATURE_MODULES } from '../src/app.module.js';
import { envSchema } from '../src/config/env.validation.js';
import { DEMO_EMAIL_DOMAIN } from '../src/database/demo/demo-content.js';
import { seedDemo } from '../src/database/demo/demo-seeder.js';
import { MailTransport } from '../src/mail/mail.transport.js';
import { MatchingService } from '../src/matching/matching.service.js';
import { WALLET_TRANSACTION_TYPES } from '../src/wallet/wallet.schemas.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';
import { restoreSeededPackages } from './helpers/point-packages.js';
import {
  insertUser,
  resetDatabase,
  testDatabaseModule,
} from './helpers/test-db.js';

/** The category the seed creates (an approved "Other" name): it survives resetDatabase. */
const APPROVED_SLUG = 'arabic-calligraphy';

type Rows = Array<Record<string, unknown>>;

/**
 * seed-demo-server on the real test database: every state exists, every balance
 * equals its ledger, a second run changes nothing, and the data is the same
 * whether AUTO_VERIFY_EMAIL is on or off.
 */
describe('seed-demo-server (real database)', () => {
  let app: INestApplicationContext | undefined;
  let dataSource: DataSource;
  const mail = new MemoryMailTransport();
  const saved = new Map<string, string | undefined>();
  let firstRun: Fingerprint;

  function setEnv(env: Record<string, string>) {
    for (const [key, value] of Object.entries(env)) {
      if (!saved.has(key)) saved.set(key, process.env[key]);
      process.env[key] = value;
    }
  }

  /** The seed's module list (FEATURE_MODULES), on the test database, no scheduler. */
  async function start(autoVerifyEmail: 'true' | 'false') {
    await app?.close();
    setEnv({
      PAYMENT_MODE: 'simulated',
      PAYMENT_WEBHOOK_SECRET: 'demo-seed-test-secret-0123456789',
      AUTO_VERIFY_EMAIL: autoVerifyEmail,
    });
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          validationSchema: envSchema,
          ignoreEnvFile: true,
        }),
        testDatabaseModule(),
        ...FEATURE_MODULES,
      ],
    })
      .overrideProvider(MailTransport)
      .useValue(mail)
      .compile();
    app = await moduleRef.init();
    dataSource = app.get(DataSource);
  }

  /** An empty database with one admin, as after the migrations and seed-admin. */
  async function freshDatabase() {
    await resetDatabase(dataSource);
    await dataSource.query(`DELETE FROM "categories" WHERE "slug" = $1`, [
      APPROVED_SLUG,
    ]);
    await restoreSeededPackages(dataSource);
    await insertUser(dataSource, { fullName: 'Admin', role: 'ADMIN' });
  }

  const query = (sql: string, params: unknown[] = []) =>
    dataSource.query(sql, params) as Promise<Rows>;

  const values = async (sql: string) =>
    (await query(sql)).map((row) => Object.values(row)[0]);

  beforeAll(async () => {
    await start('false');
    await freshDatabase();
    const result = await seedDemo(app!);
    expect(result).toMatchObject({ status: 'created', payments: true });
    firstRun = await fingerprint();
  }, 120_000);

  afterAll(async () => {
    if (app) {
      await resetDatabase(dataSource);
      await dataSource.query(`DELETE FROM "categories" WHERE "slug" = $1`, [
        APPROVED_SLUG,
      ]);
      await app.close();
    }
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('has every state of every module', async () => {
    const statuses = (table: string, column = 'status') =>
      values(`SELECT DISTINCT "${column}" FROM "${table}" ORDER BY 1`);

    expect(await statuses('bookings')).toEqual(
      [
        'ACCEPTED',
        'CANCELLED',
        'COMPLETED',
        'DECLINED',
        'DELIVERED',
        'DISPUTED',
        'PENDING',
        'RESOLVED',
      ].sort(),
    );
    expect(
      await values(
        `SELECT DISTINCT "cancelled_by" FROM "bookings" WHERE "status" = 'CANCELLED' ORDER BY 1`,
      ),
    ).toEqual(['PROVIDER', 'RECEIVER', 'SYSTEM']);
    // A delivery after a change request, and one completed by the job (no confirmation).
    expect(
      await values(
        `SELECT count(*)::int FROM "bookings" WHERE "status" = 'DELIVERED' AND "change_requests_count" > 0`,
      ),
    ).toEqual([1]);
    expect(
      await values(
        `SELECT count(*)::int FROM "booking_events" WHERE "to_status" = 'COMPLETED' AND "actor_role" = 'SYSTEM'`,
      ),
    ).toEqual([1]);
    // An upcoming session.
    expect(
      await values(
        `SELECT count(*)::int FROM "bookings" WHERE "status" = 'ACCEPTED' AND "scheduled_at" > now()`,
      ),
    ).toEqual([1]);

    expect(await statuses('services')).toEqual([
      'ACTIVE',
      'ARCHIVED',
      'PAUSED',
    ]);
    expect(await statuses('payments')).toEqual([
      'EXPIRED',
      'FAILED',
      'PAID',
      'PENDING',
    ]);
    expect(await statuses('verification_requests')).toEqual([
      'APPROVED',
      'PENDING',
      'REJECTED',
      'REVOKED',
    ]);
    expect(await statuses('category_suggestions')).toEqual([
      'APPROVED',
      'MERGED',
      'PENDING',
      'REJECTED',
    ]);
    expect(await statuses('disputes', 'decision')).toEqual([
      'PAY_PROVIDER',
      'REFUND_RECEIVER',
      'SPLIT',
      null,
    ]);
    // Two OPEN disputes: one waiting for the provider, one answered.
    expect(
      await values(
        `SELECT ("provider_responded_at" IS NOT NULL) FROM "disputes" WHERE "status" = 'OPEN' ORDER BY 1`,
      ),
    ).toEqual([false, true]);
    expect(await statuses('wallet_transactions', 'type')).toEqual(
      [...WALLET_TRANSACTION_TYPES].sort(),
    );
    expect(await statuses('reviews', 'is_hidden')).toEqual([false, true]);
    expect(await statuses('users')).toEqual(['ACTIVE', 'SUSPENDED']);
    expect(
      await values(
        `SELECT count(*)::int FROM "users" WHERE "email" LIKE '%@${DEMO_EMAIL_DOMAIN}' AND "email_verified_at" IS NULL`,
      ),
    ).toEqual([1]);
    expect(
      await values(
        `SELECT count(*)::int FROM "categories" WHERE "slug" = '${APPROVED_SLUG}'`,
      ),
    ).toEqual([1]);
    expect(
      await values(`SELECT DISTINCT "action" FROM "admin_actions" ORDER BY 1`),
    ).toEqual([
      'BADGE_APPROVED',
      'BADGE_REJECTED',
      'BADGE_REMOVED',
      'DISPUTE_RESOLVED',
      'POINTS_ADJUSTED',
      'REVIEW_HIDDEN',
      'SERVICE_ARCHIVED',
      'SUGGESTION_APPROVED',
      'SUGGESTION_MERGED',
      'SUGGESTION_REJECTED',
      'USER_SUSPENDED',
    ]);
    // Every member except Dana (unverified) has a profile category.
    expect(
      await values(
        `SELECT count(DISTINCT "user_id")::int FROM "user_categories"`,
      ),
    ).toEqual([9]);
  });

  it('keeps every balance equal to its ledger (available and held)', async () => {
    const mismatches = await query(`
      SELECT u."email", u."points_available", u."points_held",
             COALESCE(sum(t."available_change"), 0)::int AS ledger_available,
             COALESCE(sum(t."held_change"), 0)::int AS ledger_held
      FROM "users" u
      LEFT JOIN "wallet_transactions" t ON t."user_id" = u."id"
      GROUP BY u."id"
      HAVING u."points_available" <> COALESCE(sum(t."available_change"), 0)
          OR u."points_held" <> COALESCE(sum(t."held_change"), 0)`);
    expect(mismatches).toEqual([]);
    // Held points belong to open bookings only.
    expect(
      await values(`
        SELECT COALESCE(sum("points_held"), 0)::int - (
          SELECT COALESCE(sum("price_points"), 0)::int FROM "bookings"
          WHERE "status" IN ('PENDING', 'ACCEPTED', 'DELIVERED', 'DISPUTED'))
        FROM "users"`),
    ).toEqual([0]);
  });

  it('gives "Find a swap" results, the swap partner first', async () => {
    const [lina] = await values(
      `SELECT "id" FROM "users" WHERE "email" = 'lina@${DEMO_EMAIL_DOMAIN}'`,
    );
    const [programming] = await values(
      `SELECT "id" FROM "categories" WHERE "slug" = 'programming'`,
    );
    const matches = await app!.get(MatchingService).find(lina as string, {
      wantCategoryId: programming as string,
      page: 1,
      pageSize: 20,
    });

    expect(matches.data.length).toBeGreaterThanOrEqual(3);
    expect(matches.data[0]).toMatchObject({
      isMutual: true,
      service: { provider: { fullName: 'سامر الخطيب' } },
    });
  });

  it('a second run changes nothing', async () => {
    const before = await rowCounts();
    expect(await seedDemo(app!)).toEqual({
      status: 'skipped',
      existingAccounts: 10,
    });
    expect(await rowCounts()).toEqual(before);
    expect(await fingerprint()).toEqual(firstRun);
  });

  it('gives the same data with AUTO_VERIFY_EMAIL=true', async () => {
    await start('true');
    await freshDatabase();
    await seedDemo(app!);
    expect(await fingerprint()).toEqual(firstRun);
  }, 120_000);

  it('refuses to run without an admin (seed-admin first)', async () => {
    await resetDatabase(dataSource);
    await dataSource.query(`DELETE FROM "categories" WHERE "slug" = $1`, [
      APPROVED_SLUG,
    ]);
    await expect(seedDemo(app!)).rejects.toThrow('run seed-admin first');
    expect(await values(`SELECT count(*)::int FROM "users"`)).toEqual([0]);
  });

  // ------------------------------------------------------------------ helpers

  type Fingerprint = Record<string, Rows>;

  /** The data without ids and times: what must be the same on every run. */
  async function fingerprint(): Promise<Fingerprint> {
    return {
      members: await query(`
        SELECT "email", "status", "points_available", "points_held",
               ("email_verified_at" IS NOT NULL) AS email_verified,
               ("verified_badge_at" IS NOT NULL) AS badge,
               "rating_avg"::text, "rating_count", "completed_bookings_count"
        FROM "users" WHERE "role" = 'USER' ORDER BY "email"`),
      bookings: await query(`
        SELECT r."email" AS receiver, b."service_title", b."status", b."cancelled_by",
               b."price_points", b."change_requests_count"
        FROM "bookings" b JOIN "users" r ON r."id" = b."receiver_id"
        ORDER BY r."email", b."service_title", b."status"`),
      services: await query(`
        SELECT u."email", s."title", s."status", s."price_points", c."slug", s."custom_category_name",
               s."rating_avg"::text, s."rating_count"
        FROM "services" s JOIN "users" u ON u."id" = s."provider_id"
        JOIN "categories" c ON c."id" = s."category_id"
        ORDER BY u."email", s."title"`),
      ledger: await query(`
        SELECT u."email", t."type", count(*)::int AS n,
               sum(t."available_change")::int AS available, sum(t."held_change")::int AS held
        FROM "wallet_transactions" t JOIN "users" u ON u."id" = t."user_id"
        GROUP BY u."email", t."type" ORDER BY u."email", t."type"`),
      payments: await query(
        `SELECT "status", "points", "price_cents" FROM "payments" ORDER BY "status"`,
      ),
      disputes: await query(
        `SELECT "reason", "status", "decision", "receiver_percent" FROM "disputes" ORDER BY "reason", "status"`,
      ),
      reviews: await query(
        `SELECT "rating", "reviewer_role", "is_hidden", "comment" FROM "reviews" ORDER BY "comment"`,
      ),
      verification: await query(
        `SELECT u."email", v."status" FROM "verification_requests" v JOIN "users" u ON u."id" = v."user_id" ORDER BY u."email"`,
      ),
      suggestions: await query(
        `SELECT "name", "status", "request_count" FROM "category_suggestions" ORDER BY "name"`,
      ),
      profileCategories: await query(`
        SELECT u."email", c."slug", uc."custom_name"
        FROM "user_categories" uc JOIN "users" u ON u."id" = uc."user_id"
        JOIN "categories" c ON c."id" = uc."category_id"
        ORDER BY u."email", c."slug", uc."custom_name"`),
      adminActions: await query(
        `SELECT "action", count(*)::int AS n FROM "admin_actions" GROUP BY "action" ORDER BY "action"`,
      ),
    };
  }

  async function rowCounts() {
    const tables = await values(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`,
    );
    const counts: Record<string, unknown> = {};
    for (const table of tables) {
      counts[table as string] = (
        await query(`SELECT count(*)::int AS n FROM "${table as string}"`)
      )[0].n;
    }
    return counts;
  }
});
