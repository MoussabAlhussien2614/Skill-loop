import { MigrationInterface, QueryRunner } from "typeorm";

export class GiftGrantsSync1795979335650 implements MigrationInterface {
    name = 'GiftGrantsSync1795979335650'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "gift_grants" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "type" character varying(20) NOT NULL, "phone" character varying(20) NOT NULL, "user_id" uuid NOT NULL, "points" integer NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_gift_grants_type_phone" UNIQUE ("type", "phone"), CONSTRAINT "chk_gift_grants_type" CHECK ("type" IN ('WELCOME','FIRST_SERVICE')), CONSTRAINT "PK_8a4823b3c071a2583d7cc54d862" PRIMARY KEY ("id"))`);
        await queryRunner.query(`ALTER TABLE "users" ADD "first_service_bonus_at" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "users" ADD "verified_badge_at" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "users" ADD "badge_bonus_granted_at" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`CREATE UNIQUE INDEX "uq_wallet_gift_once" ON "wallet_transactions"  ("user_id", "type") WHERE "type" IN ('WELCOME_BONUS','FIRST_SERVICE_BONUS','VERIFIED_BADGE_BONUS')`);
        await queryRunner.query(`ALTER TABLE "gift_grants" ADD CONSTRAINT "fk_gift_grants_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "gift_grants" DROP CONSTRAINT "fk_gift_grants_user"`);
        await queryRunner.query(`DROP INDEX "public"."uq_wallet_gift_once"`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "badge_bonus_granted_at"`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "verified_badge_at"`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "first_service_bonus_at"`);
        await queryRunner.query(`DROP TABLE "gift_grants"`);
    }

}
