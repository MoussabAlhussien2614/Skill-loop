/** SRS 9 bookings and booking_events, the wallet_transactions.booking_id foreign key, and the booking.* settings (SRS 18). */
import { MigrationInterface, QueryRunner } from 'typeorm';

export class Bookings1796042927700 implements MigrationInterface {
  name = 'Bookings1796042927700';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "bookings" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "service_id" uuid NOT NULL, "receiver_id" uuid NOT NULL, "provider_id" uuid NOT NULL, "category_id" uuid NOT NULL, "service_title" character varying(100) NOT NULL, "service_type" character varying(12) NOT NULL, "duration_minutes" integer, "delivery_days" integer, "price_points" integer NOT NULL, "note" character varying(500) NOT NULL, "status" character varying(10) NOT NULL DEFAULT 'PENDING', "scheduled_at" TIMESTAMP WITH TIME ZONE, "due_at" TIMESTAMP WITH TIME ZONE, "delivery_note" character varying(1000), "delivery_links" jsonb NOT NULL DEFAULT '[]', "change_requests_count" integer NOT NULL DEFAULT '0', "last_change_request_note" character varying(1000), "decline_reason" character varying(300), "cancelled_by" character varying(10), "cancel_reason" character varying(300), "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "auto_complete_at" TIMESTAMP WITH TIME ZONE, "reminder_sent_at" TIMESTAMP WITH TIME ZONE, "accepted_at" TIMESTAMP WITH TIME ZONE, "delivered_at" TIMESTAMP WITH TIME ZONE, "completed_at" TIMESTAMP WITH TIME ZONE, "cancelled_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_bookings_change_requests" CHECK ("change_requests_count" >= 0), CONSTRAINT "chk_bookings_price" CHECK ("price_points" >= 1), CONSTRAINT "chk_bookings_sides" CHECK ("receiver_id" <> "provider_id"), CONSTRAINT "chk_bookings_cancelled_by" CHECK ("cancelled_by" IS NULL OR "cancelled_by" IN ('RECEIVER', 'PROVIDER', 'SYSTEM')), CONSTRAINT "chk_bookings_service_type" CHECK ("service_type" IN ('SESSION', 'DELIVERABLE')), CONSTRAINT "chk_bookings_status" CHECK ("status" IN ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'DELIVERED', 'COMPLETED', 'DISPUTED', 'RESOLVED')), CONSTRAINT "PK_bee6805982cc1e248e94ce94957" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_bookings_provider_created" ON "bookings"  ("provider_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_bookings_receiver_created" ON "bookings"  ("receiver_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_bookings_status_scheduled" ON "bookings"  ("status", "scheduled_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_bookings_status_auto_complete" ON "bookings"  ("status", "auto_complete_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_bookings_status_expires" ON "bookings"  ("status", "expires_at") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_bookings_open_per_service" ON "bookings"  ("service_id", "receiver_id") WHERE "status" IN ('PENDING', 'ACCEPTED', 'DELIVERED', 'DISPUTED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "booking_events" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "booking_id" uuid NOT NULL, "action" character varying(30) NOT NULL, "from_status" character varying(10), "to_status" character varying(10) NOT NULL, "actor_id" uuid, "actor_role" character varying(10) NOT NULL, "note" character varying(1000), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_booking_events_actor_role" CHECK ("actor_role" IN ('RECEIVER', 'PROVIDER', 'SYSTEM', 'ADMIN')), CONSTRAINT "chk_booking_events_to_status" CHECK ("to_status" IN ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'DELIVERED', 'COMPLETED', 'DISPUTED', 'RESOLVED')), CONSTRAINT "chk_booking_events_from_status" CHECK ("from_status" IS NULL OR "from_status" IN ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'DELIVERED', 'COMPLETED', 'DISPUTED', 'RESOLVED')), CONSTRAINT "PK_bb7037dff63ec344eba13da5d0b" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_booking_events_booking_created" ON "booking_events"  ("booking_id", "created_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD CONSTRAINT "fk_bookings_service" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD CONSTRAINT "fk_bookings_receiver" FOREIGN KEY ("receiver_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD CONSTRAINT "fk_bookings_provider" FOREIGN KEY ("provider_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD CONSTRAINT "fk_bookings_category" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "booking_events" ADD CONSTRAINT "fk_booking_events_booking" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "booking_events" ADD CONSTRAINT "fk_booking_events_actor" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallet_transactions" ADD CONSTRAINT "fk_wallet_transactions_booking" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    // SRS 18 booking settings
    await queryRunner.query(
      `INSERT INTO "settings" ("key", "value", "description") VALUES
       ('booking.pending_expiry_hours', '48', 'Hours before a PENDING booking is cancelled automatically (BOOK-04)'),
       ('booking.auto_complete_hours', '72', 'Hours after delivery before a booking is completed automatically (BOOK-12)'),
       ('booking.max_change_requests', '2', 'Most change requests per deliverable booking (BOOK-13)'),
       ('booking.change_redelivery_days', '3', 'Days the provider gets to deliver again after a change request (BOOK-13)'),
       ('booking.receiver_free_cancel_hours', '24', 'Hours after acceptance during which the receiver can cancel a deliverable (9.4)'),
       ('booking.reminder_hours_before', '24', 'Hours before the agreed date when the session reminder is sent (9.9)')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "settings" WHERE "key" LIKE 'booking.%'`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallet_transactions" DROP CONSTRAINT "fk_wallet_transactions_booking"`,
    );
    await queryRunner.query(
      `ALTER TABLE "booking_events" DROP CONSTRAINT "fk_booking_events_actor"`,
    );
    await queryRunner.query(
      `ALTER TABLE "booking_events" DROP CONSTRAINT "fk_booking_events_booking"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP CONSTRAINT "fk_bookings_category"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP CONSTRAINT "fk_bookings_provider"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP CONSTRAINT "fk_bookings_receiver"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP CONSTRAINT "fk_bookings_service"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_booking_events_booking_created"`,
    );
    await queryRunner.query(`DROP TABLE "booking_events"`);
    await queryRunner.query(
      `DROP INDEX "public"."uq_bookings_open_per_service"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_bookings_status_expires"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_bookings_status_auto_complete"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_bookings_status_scheduled"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_bookings_receiver_created"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_bookings_provider_created"`,
    );
    await queryRunner.query(`DROP TABLE "bookings"`);
  }
}
