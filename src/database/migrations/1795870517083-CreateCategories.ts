import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCategories1795870517083 implements MigrationInterface {
  name = 'CreateCategories1795870517083';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "categories" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name_ar" character varying(50) NOT NULL, "name_en" character varying(50) NOT NULL, "icon" character varying, "base_rate" integer NOT NULL, "base_points" integer NOT NULL, "min_points" integer NOT NULL, "max_points" integer NOT NULL, "is_active" boolean NOT NULL DEFAULT true, "is_other" boolean NOT NULL DEFAULT false, "sort_order" integer NOT NULL DEFAULT '0', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_987cd1afe799e128700b1e79b44" UNIQUE ("name_ar"), CONSTRAINT "UQ_c861ed65e9f01d9d535f6bba14d" UNIQUE ("name_en"), CONSTRAINT "chk_categories_max_points" CHECK ("max_points" >= "min_points"), CONSTRAINT "chk_categories_min_points" CHECK ("min_points" >= 1), CONSTRAINT "chk_categories_base_points" CHECK ("base_points" >= 1), CONSTRAINT "chk_categories_base_rate" CHECK ("base_rate" >= 1), CONSTRAINT "PK_24dbc6126a28ff948da33e97d3b" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_categories_is_other" ON "categories"  ("is_other") WHERE "is_other" = true`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."uq_categories_is_other"`);
    await queryRunner.query(`DROP TABLE "categories"`);
  }
}
