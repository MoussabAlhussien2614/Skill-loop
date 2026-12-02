/**
 * SRS 5.3 (v1.4.3): skills became profile categories, and the setting
 * `limits.max_skills_per_kind` became `limits.max_profile_categories`
 * (seeded by ProfileTables1796149097030). Nothing reads the old key any more,
 * so GET /admin/settings returns exactly the contract's keys.
 */
import { MigrationInterface, QueryRunner } from 'typeorm';

export class DropSkillsPerKindSetting1796226836900 implements MigrationInterface {
  name = 'DropSkillsPerKindSetting1796226836900';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "settings" WHERE "key" = 'limits.max_skills_per_kind'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The row as AdminCatalog1796142285554 seeded it (an admin's earlier value is not kept).
    await queryRunner.query(
      `INSERT INTO "settings" ("key", "value", "description") VALUES ('limits.max_skills_per_kind', '10'::jsonb, 'Most skills a member can list as offered, and as wanted (SRS 5.3)')
       ON CONFLICT ("key") DO NOTHING`,
    );
  }
}
