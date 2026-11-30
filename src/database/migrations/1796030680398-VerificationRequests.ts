/** SRS v1.3 verified badge (5.8): verification_requests. */
import { MigrationInterface, QueryRunner } from 'typeorm';

export class VerificationRequests1796030680398 implements MigrationInterface {
  name = 'VerificationRequests1796030680398';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "verification_requests" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "links" jsonb NOT NULL, "note" character varying(500), "status" character varying(10) NOT NULL DEFAULT 'PENDING', "review_reason" character varying(500), "reviewed_by" uuid, "reviewed_at" TIMESTAMP WITH TIME ZONE, "revoked_reason" character varying(500), "revoked_by" uuid, "revoked_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_verification_requests_status" CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED', 'REVOKED')), CONSTRAINT "PK_c5d405ea25e8abd5b0b096a4f6f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_verification_requests_user_created" ON "verification_requests"  ("user_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_verification_requests_status_created" ON "verification_requests"  ("status", "created_at") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_verification_requests_pending" ON "verification_requests"  ("user_id") WHERE "status" = 'PENDING'`,
    );
    await queryRunner.query(
      `ALTER TABLE "verification_requests" ADD CONSTRAINT "fk_verification_requests_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "verification_requests" ADD CONSTRAINT "fk_verification_requests_reviewed_by" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "verification_requests" ADD CONSTRAINT "fk_verification_requests_revoked_by" FOREIGN KEY ("revoked_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    // SRS 18 badge settings (VER-01, VER-06)
    await queryRunner.query(
      `INSERT INTO "settings" ("key", "value", "description") VALUES
       ('badge.reapply_days', '7', 'Days to wait before a new verified badge request after a rejection or removal (VER-06)'),
       ('badge.max_links', '5', 'Most proof links in a verified badge request (VER-01)')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "settings" WHERE "key" IN ('badge.reapply_days', 'badge.max_links')`,
    );
    await queryRunner.query(
      `ALTER TABLE "verification_requests" DROP CONSTRAINT "fk_verification_requests_revoked_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "verification_requests" DROP CONSTRAINT "fk_verification_requests_reviewed_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "verification_requests" DROP CONSTRAINT "fk_verification_requests_user"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."uq_verification_requests_pending"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_verification_requests_status_created"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_verification_requests_user_created"`,
    );
    await queryRunner.query(`DROP TABLE "verification_requests"`);
  }
}
