import { MigrationInterface, QueryRunner } from 'typeorm';

/** The seeded categories (SeedCategories1795870600000) and their pre-v1.3 values, for down(). */
// prettier-ignore
const OLD_VALUES = [
  // id, baseRate, basePoints, minPoints, maxPoints
  ['5e0c7a10-0000-4000-8000-000000000001', 20, 40, 10, 200], // Languages
  ['5e0c7a10-0000-4000-8000-000000000002', 30, 100, 15, 400], // Programming
  ['5e0c7a10-0000-4000-8000-000000000003', 25, 60, 15, 400], // Design
  ['5e0c7a10-0000-4000-8000-000000000004', 20, 15, 10, 300], // Translation
  ['5e0c7a10-0000-4000-8000-000000000005', 25, 40, 10, 200], // Music
  ['5e0c7a10-0000-4000-8000-000000000006', 20, 40, 10, 200], // Cooking
  ['5e0c7a10-0000-4000-8000-000000000007', 20, 40, 10, 200], // Crafts
  ['5e0c7a10-0000-4000-8000-000000000008', 20, 40, 10, 300], // Writing & Content
  ['5e0c7a10-0000-4000-8000-000000000009', 25, 60, 15, 400], // Marketing
  ['5e0c7a10-0000-4000-8000-000000000010', 20, 40, 10, 300], // Other
] as const;

const SEEDED_IDS = OLD_VALUES.map(([id]) => id);

/** SRS 18 pricing settings (v1.3). */
// prettier-ignore
const SETTINGS = [
  ['pricing.level_multiplier', { BEGINNER: 1.0, INTERMEDIATE: 1.25, EXPERT: 1.5 }, 'Session price multiplier by the provider level (SRS 3.2)'],
  ['pricing.complexity_multiplier', { SIMPLE: 1.0, MEDIUM: 1.3, COMPLEX: 1.6 }, 'Deliverable price multiplier by complexity (SRS 3.2)'],
  ['pricing.provider_adjust_percent', 20, 'How far a provider may move the suggested price, either way (SRS 3.4)'],
  ['services.session_durations', [60, 120], 'Allowed session lengths in minutes (SRS 7.2)'],
] as const;

/**
 * SRS v1.3 pricing (3.2, 6.4): every seeded category starts at 80 / 120 / 60 / 500,
 * and the global pricing factors become settings the admin can change.
 */
export class PricingUpdate1796028427338 implements MigrationInterface {
  name = 'PricingUpdate1796028427338';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "categories"
          SET "base_rate" = 80, "base_points" = 120, "min_points" = 60, "max_points" = 500, "updated_at" = now()
        WHERE "id" = ANY($1::uuid[])`,
      [SEEDED_IDS],
    );
    for (const [key, value, description] of SETTINGS) {
      await queryRunner.query(
        `INSERT INTO "settings" ("key", "value", "description") VALUES ($1, $2::jsonb, $3)`,
        [key, JSON.stringify(value), description],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "settings" WHERE "key" = ANY($1)`, [
      SETTINGS.map(([key]) => key),
    ]);
    for (const [id, baseRate, basePoints, minPoints, maxPoints] of OLD_VALUES) {
      await queryRunner.query(
        `UPDATE "categories"
            SET "base_rate" = $2, "base_points" = $3, "min_points" = $4, "max_points" = $5, "updated_at" = now()
          WHERE "id" = $1`,
        [id, baseRate, basePoints, minPoints, maxPoints],
      );
    }
  }
}
