/** SRS 7 services and 6.3 category suggestions, plus the setting limits.max_active_services. */
import { MigrationInterface, QueryRunner } from 'typeorm';

export class Services1796039017000 implements MigrationInterface {
  name = 'Services1796039017000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "category_suggestions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying(50) NOT NULL, "normalized_name" character varying(50) NOT NULL, "request_count" integer NOT NULL DEFAULT '1', "status" character varying(10) NOT NULL DEFAULT 'PENDING', "result_category_id" uuid, "reviewed_by" uuid, "reviewed_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_ed8845c36ebfa6e2d4d4015e26f" UNIQUE ("normalized_name"), CONSTRAINT "chk_category_suggestions_request_count" CHECK ("request_count" >= 1), CONSTRAINT "chk_category_suggestions_status" CHECK ("status" IN ('PENDING', 'APPROVED', 'MERGED', 'REJECTED')), CONSTRAINT "PK_24688b66ffa203b2327399d3066" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "services" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "provider_id" uuid NOT NULL, "category_id" uuid NOT NULL, "custom_category_name" character varying(50), "suggestion_id" uuid, "title" character varying(100) NOT NULL, "description" text NOT NULL, "type" character varying(12) NOT NULL, "duration_minutes" integer, "level" character varying(12), "mode" character varying(10), "delivery_days" integer, "complexity" character varying(10), "price_points" integer NOT NULL, "suggested_points" integer NOT NULL, "status" character varying(10) NOT NULL DEFAULT 'ACTIVE', "archived_reason" character varying(500), "archived_by" uuid, "rating_avg" numeric(3,2) NOT NULL DEFAULT '0', "rating_count" integer NOT NULL DEFAULT '0', "completed_count" integer NOT NULL DEFAULT '0', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_services_counters" CHECK ("rating_count" >= 0 AND "completed_count" >= 0), CONSTRAINT "chk_services_other" CHECK (("custom_category_name" IS NULL) = ("suggestion_id" IS NULL)), CONSTRAINT "chk_services_points" CHECK ("price_points" >= 1 AND "suggested_points" >= 1), CONSTRAINT "chk_services_delivery_days" CHECK ("delivery_days" IS NULL OR "delivery_days" BETWEEN 1 AND 30), CONSTRAINT "chk_services_duration" CHECK ("duration_minutes" IS NULL OR "duration_minutes" > 0), CONSTRAINT "chk_services_type_fields" CHECK (("type" = 'SESSION' AND "duration_minutes" IS NOT NULL AND "level" IS NOT NULL AND "mode" IS NOT NULL AND "delivery_days" IS NULL AND "complexity" IS NULL) OR ("type" = 'DELIVERABLE' AND "delivery_days" IS NOT NULL AND "complexity" IS NOT NULL AND "duration_minutes" IS NULL AND "level" IS NULL AND "mode" IS NULL)), CONSTRAINT "chk_services_complexity" CHECK ("complexity" IS NULL OR "complexity" IN ('SIMPLE', 'MEDIUM', 'COMPLEX')), CONSTRAINT "chk_services_mode" CHECK ("mode" IS NULL OR "mode" IN ('ONLINE', 'IN_PERSON', 'BOTH')), CONSTRAINT "chk_services_level" CHECK ("level" IS NULL OR "level" IN ('BEGINNER', 'INTERMEDIATE', 'EXPERT')), CONSTRAINT "chk_services_status" CHECK ("status" IN ('ACTIVE', 'PAUSED', 'ARCHIVED')), CONSTRAINT "chk_services_type" CHECK ("type" IN ('SESSION', 'DELIVERABLE')), CONSTRAINT "PK_ba2d347a3168a296416c6c5ccb2" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_services_status_created" ON "services"  ("status", "created_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_services_provider_status" ON "services"  ("provider_id", "status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_services_status_category" ON "services"  ("status", "category_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "category_suggestions" ADD CONSTRAINT "fk_category_suggestions_result_category" FOREIGN KEY ("result_category_id") REFERENCES "categories"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "category_suggestions" ADD CONSTRAINT "fk_category_suggestions_reviewed_by" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "services" ADD CONSTRAINT "fk_services_provider" FOREIGN KEY ("provider_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "services" ADD CONSTRAINT "fk_services_category" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "services" ADD CONSTRAINT "fk_services_suggestion" FOREIGN KEY ("suggestion_id") REFERENCES "category_suggestions"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "services" ADD CONSTRAINT "fk_services_archived_by" FOREIGN KEY ("archived_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    // SRS 18: most ACTIVE services per member (SRV-10, SRV-R4)
    await queryRunner.query(
      `INSERT INTO "settings" ("key", "value", "description") VALUES ('limits.max_active_services', '10', 'Most ACTIVE services per member (SRV-10)')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "settings" WHERE "key" = 'limits.max_active_services'`,
    );
    await queryRunner.query(
      `ALTER TABLE "services" DROP CONSTRAINT "fk_services_archived_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "services" DROP CONSTRAINT "fk_services_suggestion"`,
    );
    await queryRunner.query(
      `ALTER TABLE "services" DROP CONSTRAINT "fk_services_category"`,
    );
    await queryRunner.query(
      `ALTER TABLE "services" DROP CONSTRAINT "fk_services_provider"`,
    );
    await queryRunner.query(
      `ALTER TABLE "category_suggestions" DROP CONSTRAINT "fk_category_suggestions_reviewed_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "category_suggestions" DROP CONSTRAINT "fk_category_suggestions_result_category"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_services_status_category"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_services_provider_status"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_services_status_created"`,
    );
    await queryRunner.query(`DROP TABLE "services"`);
    await queryRunner.query(`DROP TABLE "category_suggestions"`);
  }
}
