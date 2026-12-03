/** SRS 11 reviews (one per side per booking), and the review.window_days setting (SRS 18). */
import { MigrationInterface, QueryRunner } from 'typeorm';

export class Reviews1796055742707 implements MigrationInterface {
  name = 'Reviews1796055742707';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "reviews" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "booking_id" uuid NOT NULL, "reviewer_id" uuid NOT NULL, "reviewee_id" uuid NOT NULL, "service_id" uuid NOT NULL, "reviewer_role" character varying(10) NOT NULL, "rating" smallint NOT NULL, "comment" character varying(500), "is_hidden" boolean NOT NULL DEFAULT false, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_reviews_not_self" CHECK ("reviewer_id" <> "reviewee_id"), CONSTRAINT "chk_reviews_reviewer_role" CHECK ("reviewer_role" IN ('RECEIVER', 'PROVIDER')), CONSTRAINT "chk_reviews_rating" CHECK ("rating" BETWEEN 1 AND 5), CONSTRAINT "PK_231ae565c273ee700b283f15c1d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_reviews_service_visible" ON "reviews"  ("service_id", "created_at") WHERE "is_hidden" = false AND "reviewer_role" = 'RECEIVER'`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_reviews_reviewee_visible" ON "reviews"  ("reviewee_id", "created_at") WHERE "is_hidden" = false`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_reviews_booking_reviewer" ON "reviews"  ("booking_id", "reviewer_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" ADD CONSTRAINT "fk_reviews_booking" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" ADD CONSTRAINT "fk_reviews_reviewer" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" ADD CONSTRAINT "fk_reviews_reviewee" FOREIGN KEY ("reviewee_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" ADD CONSTRAINT "fk_reviews_service" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    // SRS 18 setting
    await queryRunner.query(
      `INSERT INTO "settings" ("key", "value", "description") VALUES
       ('review.window_days', '14', 'Days after a booking ends during which each side can review the other (REV-03)')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "settings" WHERE "key" = 'review.window_days'`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" DROP CONSTRAINT "fk_reviews_service"`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" DROP CONSTRAINT "fk_reviews_reviewee"`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" DROP CONSTRAINT "fk_reviews_reviewer"`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" DROP CONSTRAINT "fk_reviews_booking"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."uq_reviews_booking_reviewer"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_reviews_reviewee_visible"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_reviews_service_visible"`,
    );
    await queryRunner.query(`DROP TABLE "reviews"`);
  }
}
