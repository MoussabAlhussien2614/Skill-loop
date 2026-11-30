import { MigrationInterface, QueryRunner } from "typeorm";

export class AddSettings1795983666606 implements MigrationInterface {
    name = 'AddSettings1795983666606'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "settings" ("key" character varying(100) NOT NULL, "value" jsonb NOT NULL, "description" character varying(300) NOT NULL, "updated_by" uuid, "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_c8639b7626fa94ba8265628f214" PRIMARY KEY ("key"))`);
        await queryRunner.query(
            `ALTER TABLE "settings" ADD CONSTRAINT "fk_settings_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users"("id")`,
        );
        await queryRunner.query(
            `INSERT INTO "settings" ("key", "value", "description") VALUES
            ('welcome_points', '150', 'Welcome gift points (SRS 3.5)'),
            ('gifts.first_service_points', '80', 'First published service gift (SRS 3.8)'),
            ('gifts.verified_badge_points', '100', 'Verified badge gift (SRS 3.8)')`,
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(
            `ALTER TABLE "settings" DROP CONSTRAINT "fk_settings_updated_by"`,
        );
        await queryRunner.query(`DROP TABLE "settings"`);
    }

}
