/** SRS 10 disputes (one per booking), and the dispute.* / upload.* settings (SRS 18). */
import { MigrationInterface, QueryRunner } from 'typeorm';

export class Disputes1796047597595 implements MigrationInterface {
  name = 'Disputes1796047597595';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "disputes" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "booking_id" uuid NOT NULL, "opened_by" uuid NOT NULL, "reason" character varying(20) NOT NULL, "description" character varying(2000) NOT NULL, "receiver_images" jsonb NOT NULL DEFAULT '[]', "provider_response" character varying(2000), "provider_images" jsonb NOT NULL DEFAULT '[]', "provider_responded_at" TIMESTAMP WITH TIME ZONE, "status" character varying(10) NOT NULL DEFAULT 'OPEN', "decision" character varying(20), "receiver_percent" integer, "admin_note" character varying(1000), "resolved_by" uuid, "resolved_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_722d6e06d51e51095ef73df20d4" UNIQUE ("booking_id"), CONSTRAINT "chk_disputes_resolved" CHECK (("status" = 'RESOLVED') = ("decision" IS NOT NULL AND "receiver_percent" IS NOT NULL AND "resolved_at" IS NOT NULL)), CONSTRAINT "chk_disputes_decision_percent" CHECK ("decision" IS NULL OR ("decision" = 'REFUND_RECEIVER' AND "receiver_percent" = 100) OR ("decision" = 'PAY_PROVIDER' AND "receiver_percent" = 0) OR ("decision" = 'SPLIT' AND "receiver_percent" BETWEEN 1 AND 99)), CONSTRAINT "chk_disputes_percent" CHECK ("receiver_percent" IS NULL OR "receiver_percent" BETWEEN 0 AND 100), CONSTRAINT "chk_disputes_decision" CHECK ("decision" IS NULL OR "decision" IN ('REFUND_RECEIVER', 'PAY_PROVIDER', 'SPLIT')), CONSTRAINT "chk_disputes_status" CHECK ("status" IN ('OPEN', 'RESOLVED')), CONSTRAINT "chk_disputes_reason" CHECK ("reason" IN ('PROVIDER_NO_SHOW', 'NOT_DELIVERED', 'POOR_QUALITY', 'NOT_AS_DESCRIBED', 'OTHER')), CONSTRAINT "PK_3c97580d01c1a4b0b345c42a107" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_disputes_status_created" ON "disputes"  ("status", "created_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "disputes" ADD CONSTRAINT "fk_disputes_booking" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "disputes" ADD CONSTRAINT "fk_disputes_opened_by" FOREIGN KEY ("opened_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "disputes" ADD CONSTRAINT "fk_disputes_resolved_by" FOREIGN KEY ("resolved_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    // SRS 18 settings
    await queryRunner.query(
      `INSERT INTO "settings" ("key", "value", "description") VALUES
       ('dispute.max_images', '5', 'Most images per dispute side (DISP-02, DISP-04)'),
       ('dispute.provider_response_hours', '48', 'Hours the admin waits for the provider before deciding (DISP-06)'),
       ('upload.max_image_mb', '5', 'Largest uploaded image in MB (NFR-04)')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "settings" WHERE "key" IN ('dispute.max_images', 'dispute.provider_response_hours', 'upload.max_image_mb')`,
    );
    await queryRunner.query(
      `ALTER TABLE "disputes" DROP CONSTRAINT "fk_disputes_resolved_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "disputes" DROP CONSTRAINT "fk_disputes_opened_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "disputes" DROP CONSTRAINT "fk_disputes_booking"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_disputes_status_created"`,
    );
    await queryRunner.query(`DROP TABLE "disputes"`);
  }
}
