import { MigrationInterface, QueryRunner } from "typeorm";

export class ProfileTables1796149097030 implements MigrationInterface {
    name = 'ProfileTables1796149097030'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "user_categories" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "category_id" uuid NOT NULL, "custom_name" character varying(50), "name_key" character varying(50) NOT NULL DEFAULT '', "suggestion_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_user_categories_member_category" UNIQUE ("user_id", "category_id", "name_key"), CONSTRAINT "chk_user_categories_other" CHECK (("custom_name" IS NULL) = ("suggestion_id" IS NULL)), CONSTRAINT "PK_bfff3649c69b4d58dd0e7e1d35d" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "user_links" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "name" character varying(40) NOT NULL, "url" character varying(500) NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_user_links_url" CHECK ("url" ~* '^https://'), CONSTRAINT "PK_9eb83d225b238275d61eeedd8b1" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "idx_user_links_user_created" ON "user_links"  ("user_id", "created_at") `);
        await queryRunner.query(`ALTER TABLE "user_categories" ADD CONSTRAINT "fk_user_categories_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "user_categories" ADD CONSTRAINT "fk_user_categories_category" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "user_categories" ADD CONSTRAINT "fk_user_categories_suggestion" FOREIGN KEY ("suggestion_id") REFERENCES "category_suggestions"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "user_links" ADD CONSTRAINT "fk_user_links_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(
            `INSERT INTO "settings" ("key", "value", "description") VALUES
        ('limits.max_profile_categories', '10', 'Most categories on a member profile (PROF-03)'),
        ('limits.max_links', '10', 'Most links on a member profile (PROF-05)')
        ON CONFLICT ("key") DO NOTHING`,
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(
            // limits.max_links stays: AdminCatalog1796142285554 owns that row.
            `DELETE FROM "settings" WHERE "key" IN ('limits.max_profile_categories')`,
        );
        await queryRunner.query(`ALTER TABLE "user_links" DROP CONSTRAINT "fk_user_links_user"`);
        await queryRunner.query(`ALTER TABLE "user_categories" DROP CONSTRAINT "fk_user_categories_suggestion"`);
        await queryRunner.query(`ALTER TABLE "user_categories" DROP CONSTRAINT "fk_user_categories_category"`);
        await queryRunner.query(`ALTER TABLE "user_categories" DROP CONSTRAINT "fk_user_categories_user"`);
        await queryRunner.query(`DROP INDEX "public"."idx_user_links_user_created"`);
        await queryRunner.query(`DROP TABLE "user_links"`);
        await queryRunner.query(`DROP TABLE "user_categories"`);
    }

}
