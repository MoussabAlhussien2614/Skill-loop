/**
 * SRS 14 (admin, branch 1): the `admin_actions` log (ADM-11, ERD) and the 6
 * SRS 18 settings no migration had seeded yet, so GET /admin/settings
 * returns every key of the contract's `Settings`. Nothing reads those 6
 * yet (auth and skills / links are the partner's).
 */
import { MigrationInterface, QueryRunner } from 'typeorm';

// prettier-ignore
const NEW_SETTINGS = [
  ['limits.max_skills_per_kind', '10', 'Most skills a member can list as offered, and as wanted (SRS 5.3)'],
  ['limits.max_links', '10', 'Most portfolio links on a profile (SRS 5.4)'],
  ['auth.access_token_minutes', '15', 'Minutes an access token stays valid (AUTH-08)'],
  ['auth.refresh_token_days', '30', 'Days a refresh token stays valid (AUTH-08)'],
  ['auth.verify_email_hours', '24', 'Hours an email verification link stays valid (AUTH-02)'],
  ['auth.reset_password_minutes', '60', 'Minutes a password reset link stays valid (AUTH-11)'],
] as const;

export class AdminCatalog1796142285554 implements MigrationInterface {
  name = 'AdminCatalog1796142285554';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "admin_actions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "admin_id" uuid NOT NULL, "action" character varying(50) NOT NULL, "target_type" character varying(30) NOT NULL, "target_id" uuid, "details" jsonb NOT NULL DEFAULT '{}', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_08d0b319675c4968ff9e0dca4c3" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_admin_actions_admin" ON "admin_actions" ("admin_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_admin_actions_target" ON "admin_actions" ("target_type", "target_id", "created_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "admin_actions" ADD CONSTRAINT "fk_admin_actions_admin" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );

    for (const [key, value, description] of NEW_SETTINGS) {
      await queryRunner.query(
        `INSERT INTO "settings" ("key", "value", "description") VALUES ($1, $2::jsonb, $3)
         ON CONFLICT ("key") DO NOTHING`,
        [key, value, description],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "settings" WHERE "key" = ANY($1)`, [
      NEW_SETTINGS.map(([key]) => key),
    ]);
    await queryRunner.query(
      `ALTER TABLE "admin_actions" DROP CONSTRAINT "fk_admin_actions_admin"`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_admin_actions_target"`);
    await queryRunner.query(`DROP INDEX "public"."idx_admin_actions_admin"`);
    await queryRunner.query(`DROP TABLE "admin_actions"`);
  }
}
