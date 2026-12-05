import { MigrationInterface, QueryRunner } from 'typeorm';

export class Notifications1796461200000 implements MigrationInterface {
  name = 'Notifications1796461200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "notifications" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "type" varchar(40) NOT NULL,
        "data" jsonb NOT NULL DEFAULT '{}',
        "read_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_notifications" PRIMARY KEY ("id"),
        CONSTRAINT "fk_notifications_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "ck_notifications_type" CHECK ("type" IN (
          'BOOKING_REQUESTED', 'BOOKING_ACCEPTED', 'BOOKING_DECLINED',
          'BOOKING_CANCELLED', 'BOOKING_DELIVERED', 'BOOKING_CHANGES_REQUESTED',
          'BOOKING_COMPLETED', 'BOOKING_EXPIRED', 'SESSION_REMINDER',
          'DISPUTE_OPENED', 'DISPUTE_QUEUED', 'DISPUTE_RESOLVED',
          'POINTS_PURCHASED', 'PAYMENT_FAILED', 'FIRST_SERVICE_POINTS',
          'BADGE_APPROVED', 'BADGE_REJECTED', 'BADGE_REMOVED', 'SUGGESTION_ACCEPTED'
        ))
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_notifications_user_created" ON "notifications" ("user_id", "created_at" DESC, "id" DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_notifications_user_unread" ON "notifications" ("user_id", "created_at" DESC) WHERE "read_at" IS NULL
    `);
    await queryRunner.query(`
      INSERT INTO "settings" ("key", "value", "description") VALUES
        ('notifications.retention_days', '90', 'Days to keep read notifications'),
        ('notifications.max_per_user', '200', 'Maximum notifications retained per member')
      ON CONFLICT ("key") DO NOTHING
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM "settings" WHERE "key" IN ('notifications.retention_days', 'notifications.max_per_user')
    `);
    await queryRunner.query('DROP TABLE "notifications"');
  }
}
