import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateAuthTables1795865297371 implements MigrationInterface {
    name = 'CreateAuthTables1795865297371'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "email_tokens" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "type" character varying(20) NOT NULL, "token_hash" character varying(64) NOT NULL, "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "used_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_8acb431edfc9f9d0e77741468ed" UNIQUE ("token_hash"), CONSTRAINT "chk_email_tokens_type" CHECK ("type" IN ('VERIFY_EMAIL', 'RESET_PASSWORD')), CONSTRAINT "PK_08abb3fa348e894c274a6730d35" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_018295f41628791c301bfe8b62" ON "email_tokens"  ("user_id") `);
        await queryRunner.query(`CREATE TABLE "refresh_tokens" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "token_hash" character varying(64) NOT NULL, "user_agent" character varying(300), "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "revoked_at" TIMESTAMP WITH TIME ZONE, "replaced_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_a7838d2ba25be1342091b6695f1" UNIQUE ("token_hash"), CONSTRAINT "PK_7d8bee0204106019488c4c50ffa" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_3ddc983c5f7bcf132fd8732c3f" ON "refresh_tokens"  ("user_id") `);
        await queryRunner.query(`CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "full_name" character varying(100) NOT NULL, "email" character varying(255) NOT NULL, "phone" character varying(20), "password_hash" character varying(255), "google_id" character varying(255), "photo_url" character varying(500), "bio" character varying(500), "city" character varying(60), "language" character varying(2) NOT NULL DEFAULT 'ar', "role" character varying(10) NOT NULL DEFAULT 'USER', "status" character varying(10) NOT NULL DEFAULT 'ACTIVE', "suspended_reason" character varying(500), "suspended_at" TIMESTAMP WITH TIME ZONE, "email_verified_at" TIMESTAMP WITH TIME ZONE, "welcome_granted_at" TIMESTAMP WITH TIME ZONE, "points_available" integer NOT NULL DEFAULT '0', "points_held" integer NOT NULL DEFAULT '0', "rating_avg" numeric(3,2) NOT NULL DEFAULT '0', "rating_count" integer NOT NULL DEFAULT '0', "completed_bookings_count" integer NOT NULL DEFAULT '0', "last_login_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"), CONSTRAINT "UQ_a000cca60bcf04454e727699490" UNIQUE ("phone"), CONSTRAINT "UQ_0bd5012aeb82628e07f6a1be53b" UNIQUE ("google_id"), CONSTRAINT "chk_users_status" CHECK ("status" IN ('ACTIVE', 'SUSPENDED')), CONSTRAINT "chk_users_role" CHECK ("role" IN ('USER', 'ADMIN')), CONSTRAINT "chk_users_language" CHECK ("language" IN ('ar', 'en')), CONSTRAINT "chk_users_points" CHECK ("points_available" >= 0 AND "points_held" >= 0), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "wallet_transactions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "type" character varying(30) NOT NULL, "available_change" integer NOT NULL, "held_change" integer NOT NULL, "available_after" integer NOT NULL, "held_after" integer NOT NULL, "booking_id" uuid, "note" character varying(300), "created_by" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_wallet_transactions_type" CHECK ("type" IN ('WELCOME_BONUS','BOOKING_HOLD','BOOKING_REFUND','BOOKING_PAYMENT','BOOKING_EARNING','DISPUTE_REFUND','DISPUTE_EARNING','ADMIN_ADJUSTMENT')), CONSTRAINT "PK_5120f131bde2cda940ec1a621db" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "idx_wallet_user_created" ON "wallet_transactions"  ("user_id", "created_at") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "uq_wallet_booking_type_user" ON "wallet_transactions"  ("booking_id", "type", "user_id") WHERE "booking_id" IS NOT NULL`);
        await queryRunner.query(`CREATE TABLE "welcome_grants" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "phone" character varying(20) NOT NULL, "user_id" uuid NOT NULL, "points" integer NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_1cf113c2c016bfedb45c7472db6" UNIQUE ("phone"), CONSTRAINT "PK_fe7dbb5733b177e468cffedfa5b" PRIMARY KEY ("id"))`);
        await queryRunner.query(`ALTER TABLE "refresh_tokens" ADD CONSTRAINT "fk_refresh_tokens_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE`);
        await queryRunner.query(`ALTER TABLE "email_tokens" ADD CONSTRAINT "fk_email_tokens_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE`);
        await queryRunner.query(`ALTER TABLE "welcome_grants" ADD CONSTRAINT "fk_welcome_grants_user" FOREIGN KEY ("user_id") REFERENCES "users"("id")`);
        await queryRunner.query(`ALTER TABLE "wallet_transactions" ADD CONSTRAINT "fk_wallet_transactions_user" FOREIGN KEY ("user_id") REFERENCES "users"("id")`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "wallet_transactions" DROP CONSTRAINT "fk_wallet_transactions_user" FOREIGN KEY ("user_id") REFERENCES "users"("id")`);
        await queryRunner.query(`ALTER TABLE "welcome_grants" DROP CONSTRAINT "fk_welcome_grants_user" FOREIGN KEY ("user_id") REFERENCES "users"("id")`);
        await queryRunner.query(`ALTER TABLE "email_tokens" DROP CONSTRAINT "fk_email_tokens_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE`);
        await queryRunner.query(`ALTER TABLE "refresh_tokens" DROP CONSTRAINT "fk_refresh_tokens_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE`);
        await queryRunner.query(`DROP TABLE "welcome_grants"`);
        await queryRunner.query(`DROP INDEX "public"."uq_wallet_booking_type_user"`);
        await queryRunner.query(`DROP INDEX "public"."idx_wallet_user_created"`);
        await queryRunner.query(`DROP TABLE "wallet_transactions"`);
        await queryRunner.query(`DROP TABLE "users"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_3ddc983c5f7bcf132fd8732c3f"`);
        await queryRunner.query(`DROP TABLE "refresh_tokens"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_018295f41628791c301bfe8b62"`);
        await queryRunner.query(`DROP TABLE "email_tokens"`);
    }

}
