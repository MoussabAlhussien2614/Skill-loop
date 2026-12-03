import { MigrationInterface, QueryRunner } from 'typeorm';

const OLD_TYPES = `'WELCOME_BONUS','BOOKING_HOLD','BOOKING_REFUND','BOOKING_PAYMENT','BOOKING_EARNING','DISPUTE_REFUND','DISPUTE_EARNING','ADMIN_ADJUSTMENT'`;
const NEW_TYPES = `'WELCOME_BONUS','FIRST_SERVICE_BONUS','VERIFIED_BADGE_BONUS','PURCHASE','BOOKING_HOLD','BOOKING_REFUND','BOOKING_PAYMENT','BOOKING_EARNING','DISPUTE_REFUND','DISPUTE_EARNING','ADMIN_ADJUSTMENT'`;

/**
 * Completes GiftGrantsSync1795979335650 (spec v1.3), which TypeORM generated
 * without two changes it cannot detect:
 * 1. the wallet_transactions type CHECK still allowed only the old types, so
 *    FIRST_SERVICE_BONUS, VERIFIED_BADGE_BONUS and PURCHASE were refused;
 * 2. the old welcome_grants table was left behind: its rows move into
 *    gift_grants (type WELCOME) and the table is dropped.
 */
export class WalletTypesFix1796030600000 implements MigrationInterface {
  name = 'WalletTypesFix1796030600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "wallet_transactions" DROP CONSTRAINT "chk_wallet_transactions_type"`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallet_transactions" ADD CONSTRAINT "chk_wallet_transactions_type" CHECK ("type" IN (${NEW_TYPES}))`,
    );

    if (await queryRunner.hasTable('welcome_grants')) {
      await queryRunner.query(
        `INSERT INTO "gift_grants" ("type", "phone", "user_id", "points", "created_at")
         SELECT 'WELCOME', "phone", "user_id", "points", "created_at" FROM "welcome_grants"
         ON CONFLICT ("type", "phone") DO NOTHING`,
      );
      await queryRunner.query(`DROP TABLE "welcome_grants"`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The table as CreateAuthTables1795865297371 made it, refilled from gift_grants.
    await queryRunner.query(
      `CREATE TABLE "welcome_grants" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "phone" character varying(20) NOT NULL, "user_id" uuid NOT NULL, "points" integer NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_1cf113c2c016bfedb45c7472db6" UNIQUE ("phone"), CONSTRAINT "PK_fe7dbb5733b177e468cffedfa5b" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "welcome_grants" ADD CONSTRAINT "fk_welcome_grants_user" FOREIGN KEY ("user_id") REFERENCES "users"("id")`,
    );
    await queryRunner.query(
      `INSERT INTO "welcome_grants" ("phone", "user_id", "points", "created_at")
       SELECT "phone", "user_id", "points", "created_at" FROM "gift_grants" WHERE "type" = 'WELCOME'`,
    );
    // Fails if rows of the new types exist: remove them on purpose first, never silently.
    await queryRunner.query(
      `ALTER TABLE "wallet_transactions" DROP CONSTRAINT "chk_wallet_transactions_type"`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallet_transactions" ADD CONSTRAINT "chk_wallet_transactions_type" CHECK ("type" IN (${OLD_TYPES}))`,
    );
  }
}
