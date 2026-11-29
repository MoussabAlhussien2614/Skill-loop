import { MigrationInterface, QueryRunner } from 'typeorm';

const OLD_TYPES = `'WELCOME_BONUS','BOOKING_HOLD','BOOKING_REFUND','BOOKING_PAYMENT','BOOKING_EARNING','DISPUTE_REFUND','DISPUTE_EARNING','ADMIN_ADJUSTMENT'`;
const NEW_TYPES = `'WELCOME_BONUS','FIRST_SERVICE_BONUS','VERIFIED_BADGE_BONUS','PURCHASE','BOOKING_HOLD','BOOKING_REFUND','BOOKING_PAYMENT','BOOKING_EARNING','DISPUTE_REFUND','DISPUTE_EARNING','ADMIN_ADJUSTMENT'`;
const GIFT_TYPES = `'WELCOME_BONUS','FIRST_SERVICE_BONUS','VERIFIED_BADGE_BONUS'`;

/**
 * SRS v1.3 gift points (3.5, 3.8): `welcome_grants` becomes `gift_grants`
 * (one gift of each type per phone), the once-per-account columns on users,
 * the new wallet transaction types and the once-per-account gift index.
 * The table is renamed, not recreated, so existing welcome grants are kept.
 */
export class GiftGrants1795976000000 implements MigrationInterface {
  name = 'GiftGrants1795976000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // welcome_grants -> gift_grants; existing rows are welcome grants
    await queryRunner.query(
      `ALTER TABLE "welcome_grants" RENAME TO "gift_grants"`,
    );
    await queryRunner.query(
      `ALTER TABLE "gift_grants" ADD "type" character varying(20) NOT NULL DEFAULT 'WELCOME'`,
    );
    await queryRunner.query(
      `ALTER TABLE "gift_grants" ALTER COLUMN "type" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "gift_grants" DROP CONSTRAINT "UQ_1cf113c2c016bfedb45c7472db6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "gift_grants" ADD CONSTRAINT "uq_gift_grants_type_phone" UNIQUE ("type", "phone")`,
    );
    await queryRunner.query(
      `ALTER TABLE "gift_grants" ADD CONSTRAINT "chk_gift_grants_type" CHECK ("type" IN ('WELCOME', 'FIRST_SERVICE'))`,
    );
    // the names TypeORM derives for the new table, so later diffs stay clean
    await queryRunner.query(
      `ALTER TABLE "gift_grants" RENAME CONSTRAINT "PK_fe7dbb5733b177e468cffedfa5b" TO "PK_8a4823b3c071a2583d7cc54d862"`,
    );
    await queryRunner.query(
      `ALTER TABLE "gift_grants" RENAME CONSTRAINT "fk_welcome_grants_user" TO "fk_gift_grants_user"`,
    );

    // once-per-account markers (3.8, 5.8)
    await queryRunner.query(
      `ALTER TABLE "users" ADD "first_service_bonus_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "verified_badge_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "badge_bonus_granted_at" TIMESTAMP WITH TIME ZONE`,
    );

    // new transaction types (12.4) and each gift once per account (WAL-R5)
    await queryRunner.query(
      `ALTER TABLE "wallet_transactions" DROP CONSTRAINT "chk_wallet_transactions_type"`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallet_transactions" ADD CONSTRAINT "chk_wallet_transactions_type" CHECK ("type" IN (${NEW_TYPES}))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_wallet_gift_once" ON "wallet_transactions" ("user_id", "type") WHERE "type" IN (${GIFT_TYPES})`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."uq_wallet_gift_once"`);
    // Fails if rows of the new types exist: delete them first on purpose, never silently.
    await queryRunner.query(
      `ALTER TABLE "wallet_transactions" DROP CONSTRAINT "chk_wallet_transactions_type"`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallet_transactions" ADD CONSTRAINT "chk_wallet_transactions_type" CHECK ("type" IN (${OLD_TYPES}))`,
    );

    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN "badge_bonus_granted_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN "verified_badge_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN "first_service_bonus_at"`,
    );

    await queryRunner.query(
      `ALTER TABLE "gift_grants" RENAME CONSTRAINT "fk_gift_grants_user" TO "fk_welcome_grants_user"`,
    );
    await queryRunner.query(
      `ALTER TABLE "gift_grants" RENAME CONSTRAINT "PK_8a4823b3c071a2583d7cc54d862" TO "PK_fe7dbb5733b177e468cffedfa5b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "gift_grants" DROP CONSTRAINT "chk_gift_grants_type"`,
    );
    await queryRunner.query(
      `ALTER TABLE "gift_grants" DROP CONSTRAINT "uq_gift_grants_type_phone"`,
    );
    // The old table had one row per phone: only welcome grants fit back in it.
    await queryRunner.query(
      `DELETE FROM "gift_grants" WHERE "type" <> 'WELCOME'`,
    );
    await queryRunner.query(`ALTER TABLE "gift_grants" DROP COLUMN "type"`);
    await queryRunner.query(
      `ALTER TABLE "gift_grants" ADD CONSTRAINT "UQ_1cf113c2c016bfedb45c7472db6" UNIQUE ("phone")`,
    );
    await queryRunner.query(
      `ALTER TABLE "gift_grants" RENAME TO "welcome_grants"`,
    );
  }
}
