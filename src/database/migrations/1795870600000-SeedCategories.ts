import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The initial categories from SRS 6.4. Fixed ids so every environment (and
 * any fixture that points at a category) agrees on them; the admin can change
 * everything else later.
 */
// prettier-ignore
const CATEGORIES = [
  // id, nameEn, nameAr, baseRate, basePoints, minPoints, maxPoints, isOther
  ['5e0c7a10-0000-4000-8000-000000000001', 'Languages', 'لغات', 20, 40, 10, 200, false],
  ['5e0c7a10-0000-4000-8000-000000000002', 'Programming', 'برمجة', 30, 100, 15, 400, false],
  ['5e0c7a10-0000-4000-8000-000000000003', 'Design', 'تصميم', 25, 60, 15, 400, false],
  ['5e0c7a10-0000-4000-8000-000000000004', 'Translation', 'ترجمة', 20, 15, 10, 300, false],
  ['5e0c7a10-0000-4000-8000-000000000005', 'Music', 'موسيقى', 25, 40, 10, 200, false],
  ['5e0c7a10-0000-4000-8000-000000000006', 'Cooking', 'طبخ', 20, 40, 10, 200, false],
  ['5e0c7a10-0000-4000-8000-000000000007', 'Crafts', 'حِرف', 20, 40, 10, 200, false],
  ['5e0c7a10-0000-4000-8000-000000000008', 'Writing & Content', 'كتابة ومحتوى', 20, 40, 10, 300, false],
  ['5e0c7a10-0000-4000-8000-000000000009', 'Marketing', 'تسويق', 25, 60, 15, 400, false],
  ['5e0c7a10-0000-4000-8000-000000000010', 'Other', 'أخرى', 20, 40, 10, 300, true],
] as const;

export class SeedCategories1795870600000 implements MigrationInterface {
  name = 'SeedCategories1795870600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [index, row] of CATEGORIES.entries()) {
      const [
        id,
        nameEn,
        nameAr,
        baseRate,
        basePoints,
        minPoints,
        maxPoints,
        isOther,
      ] = row;
      await queryRunner.query(
        `INSERT INTO "categories" ("id", "name_en", "name_ar", "base_rate", "base_points", "min_points", "max_points", "is_other", "sort_order")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          id,
          nameEn,
          nameAr,
          baseRate,
          basePoints,
          minPoints,
          maxPoints,
          isOther,
          index + 1,
        ],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "categories" WHERE "id" = ANY($1::uuid[])`,
      [CATEGORIES.map(([id]) => id)],
    );
  }
}
