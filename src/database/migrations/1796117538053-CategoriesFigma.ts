/**
 * SRS v1.4.2 (6.2, 6.4): categories get a fixed `slug`, `icon` becomes one of
 * 10 keys, and the seed follows the approved design. No row is deleted: the 4
 * old categories are renamed in place, keeping their ids, so services,
 * bookings and suggestions stay linked. Pricing is not touched.
 */
import { MigrationInterface, QueryRunner } from 'typeorm';

const ID = (n: number) =>
  `5e0c7a10-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;

// prettier-ignore
const NEW_VALUES = [
  // id, nameEn, nameAr, slug, icon, sortOrder
  [ID(3), 'Design', 'التصميم', 'design', 'design', 1],
  [ID(2), 'Programming', 'البرمجة', 'programming', 'programming', 2],
  [ID(1), 'Languages', 'اللغات', 'languages', 'languages', 3],
  [ID(5), 'Music', 'الموسيقى', 'music', 'music', 4],
  [ID(6), 'Cooking', 'الطبخ', 'cooking', 'cooking', 5],
  [ID(4), 'Business', 'الأعمال', 'business', 'business', 6], // was Translation
  [ID(9), 'Digital Marketing', 'التسويق الرقمي', 'digital-marketing', 'digital-marketing', 7], // was Marketing
  [ID(7), 'Voice-over', 'التعليق الصوتي', 'voice-over', 'voice-over', 8], // was Crafts
  [ID(8), 'AI Services', 'ذكاء اصطناعي', 'ai-services', 'ai-services', 9], // was Writing & Content
  [ID(10), 'Other Skills & Services', 'مهارات وخدمات أخرى', 'other', 'general', 10], // is_other
] as const;

/** The SeedCategories values, for down(). Icons were all null. */
// prettier-ignore
const OLD_VALUES = [
  // id, nameEn, nameAr, sortOrder
  [ID(1), 'Languages', 'لغات', 1],
  [ID(2), 'Programming', 'برمجة', 2],
  [ID(3), 'Design', 'تصميم', 3],
  [ID(4), 'Translation', 'ترجمة', 4],
  [ID(5), 'Music', 'موسيقى', 5],
  [ID(6), 'Cooking', 'طبخ', 6],
  [ID(7), 'Crafts', 'حِرف', 7],
  [ID(8), 'Writing & Content', 'كتابة ومحتوى', 8],
  [ID(9), 'Marketing', 'تسويق', 9],
  [ID(10), 'Other', 'أخرى', 10],
] as const;

const ICONS = `'design', 'programming', 'languages', 'music', 'cooking', 'business', 'digital-marketing', 'voice-over', 'ai-services', 'general'`;

export class CategoriesFigma1796117538053 implements MigrationInterface {
  name = 'CategoriesFigma1796117538053';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "categories" ADD "slug" character varying(50)`,
    );

    // The 10 seeded rows, by id. Old and new names never overlap, so the
    // unique name indexes hold at every step.
    for (const [id, nameEn, nameAr, slug, icon, sortOrder] of NEW_VALUES) {
      await queryRunner.query(
        `UPDATE "categories"
            SET "name_en" = $2, "name_ar" = $3, "slug" = $4, "icon" = $5, "sort_order" = $6
          WHERE "id" = $1`,
        [id, nameEn, nameAr, slug, icon, sortOrder],
      );
    }

    // Any other row (added by an admin in some environment): a slug from the
    // English name, with the start of the id when it would clash.
    await queryRunner.query(
      `WITH extra AS (
         SELECT "id",
                COALESCE(NULLIF(trim(BOTH '-' FROM regexp_replace(lower("name_en"), '[^a-z0-9]+', '-', 'g')), ''), 'category') AS base
           FROM "categories" WHERE "slug" IS NULL
       ), ranked AS (
         SELECT e."id", e.base,
                EXISTS (SELECT 1 FROM "categories" c WHERE c."slug" = e.base)
                  OR row_number() OVER (PARTITION BY e.base ORDER BY e."id") > 1 AS clash
           FROM extra e
       )
       UPDATE "categories" c
          SET "slug" = CASE
                WHEN r.clash THEN rtrim(left(r.base, 41), '-') || '-' || left(c."id"::text, 8)
                ELSE rtrim(left(r.base, 50), '-')
              END
         FROM ranked r
        WHERE c."id" = r."id"`,
    );
    await queryRunner.query(
      `UPDATE "categories" SET "icon" = 'general' WHERE "icon" IS NULL OR "icon" NOT IN (${ICONS})`,
    );

    await queryRunner.query(
      `ALTER TABLE "categories" ALTER COLUMN "slug" SET NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_categories_slug" ON "categories" ("slug") `,
    );
    await queryRunner.query(
      `ALTER TABLE "categories" ADD CONSTRAINT "chk_categories_slug" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')`,
    );
    await queryRunner.query(
      `ALTER TABLE "categories" ALTER COLUMN "icon" SET DEFAULT 'general'`,
    );
    await queryRunner.query(
      `ALTER TABLE "categories" ALTER COLUMN "icon" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "categories" ADD CONSTRAINT "chk_categories_icon" CHECK ("icon" IN (${ICONS}))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "categories" DROP CONSTRAINT "chk_categories_icon"`,
    );
    await queryRunner.query(
      `ALTER TABLE "categories" ALTER COLUMN "icon" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "categories" ALTER COLUMN "icon" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "categories" DROP CONSTRAINT "chk_categories_slug"`,
    );
    await queryRunner.query(`DROP INDEX "public"."uq_categories_slug"`);
    await queryRunner.query(`ALTER TABLE "categories" DROP COLUMN "slug"`);

    // Old names, no icon and the old order for the seeded rows. Other rows
    // keep `general` (their earlier free-text icon is not known any more).
    for (const [id, nameEn, nameAr, sortOrder] of OLD_VALUES) {
      await queryRunner.query(
        `UPDATE "categories"
            SET "name_en" = $2, "name_ar" = $3, "icon" = NULL, "sort_order" = $4
          WHERE "id" = $1`,
        [id, nameEn, nameAr, sortOrder],
      );
    }
  }
}
