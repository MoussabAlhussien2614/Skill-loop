import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The initial points packages (SRS 3.9, 12.7). Fixed ids so every environment
 * agrees on them; the admin can change or deactivate them later.
 */
// prettier-ignore
const PACKAGES = [
  // id, code, nameAr, nameEn, points, priceCents, sortOrder
  ['7a1e5c00-0000-4000-8000-000000000001', 'STARTER', 'باقة البداية', 'Starter', 220, 2000, 1],
  ['7a1e5c00-0000-4000-8000-000000000002', 'GROWTH', 'باقة النمو', 'Growth', 400, 3500, 2],
  ['7a1e5c00-0000-4000-8000-000000000003', 'SCALE', 'باقة التوسّع', 'Scale', 600, 5000, 3],
] as const;

/** SRS v1.3 buying points (12.7): point_packages (+ seed), payments, wallet_transactions.payment_id. */
export class Payments1796030681398 implements MigrationInterface {
  name = 'Payments1796030681398';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "point_packages" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "code" character varying(30) NOT NULL, "name_ar" character varying(40) NOT NULL, "name_en" character varying(40) NOT NULL, "points" integer NOT NULL, "price_cents" integer NOT NULL, "currency" character varying(3) NOT NULL DEFAULT 'USD', "is_active" boolean NOT NULL DEFAULT true, "sort_order" integer NOT NULL DEFAULT '0', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_point_packages_code" UNIQUE ("code"), CONSTRAINT "chk_point_packages_price_cents" CHECK ("price_cents" >= 1), CONSTRAINT "chk_point_packages_points" CHECK ("points" >= 1), CONSTRAINT "PK_125dd24af137397d6b7fcec7f0a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "payments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "package_id" uuid NOT NULL, "points" integer NOT NULL, "price_cents" integer NOT NULL, "currency" character varying(3) NOT NULL, "status" character varying(10) NOT NULL DEFAULT 'PENDING', "gateway" character varying(30) NOT NULL, "gateway_reference" character varying(255), "return_to" character varying(300), "terms_accepted_at" TIMESTAMP WITH TIME ZONE NOT NULL, "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "paid_at" TIMESTAMP WITH TIME ZONE, "failed_at" TIMESTAMP WITH TIME ZONE, "failure_reason" character varying(500), "gateway_payload" jsonb, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_payments_gateway_reference" UNIQUE ("gateway_reference"), CONSTRAINT "chk_payments_status" CHECK ("status" IN ('PENDING', 'PAID', 'FAILED', 'EXPIRED')), CONSTRAINT "PK_197ab7af18c93fbb0c9b28b4a59" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_payments_user_created" ON "payments" ("user_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_payments_status_expires" ON "payments" ("status", "expires_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "wallet_transactions" ADD "payment_id" uuid`,
    );
    // One payment never adds points twice (PAY-R4). The name is the one TypeORM derives.
    await queryRunner.query(
      `ALTER TABLE "wallet_transactions" ADD CONSTRAINT "UQ_36880c44e3b71ac576c560e9ee3" UNIQUE ("payment_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" ADD CONSTRAINT "fk_payments_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" ADD CONSTRAINT "fk_payments_package" FOREIGN KEY ("package_id") REFERENCES "point_packages"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallet_transactions" ADD CONSTRAINT "fk_wallet_transactions_payment" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );

    for (const [
      id,
      code,
      nameAr,
      nameEn,
      points,
      priceCents,
      sortOrder,
    ] of PACKAGES) {
      await queryRunner.query(
        `INSERT INTO "point_packages" ("id", "code", "name_ar", "name_en", "points", "price_cents", "currency", "sort_order")
         VALUES ($1, $2, $3, $4, $5, $6, 'USD', $7)`,
        [id, code, nameAr, nameEn, points, priceCents, sortOrder],
      );
    }
    // SRS 18 payment settings (PAY-10, PAY-12)
    await queryRunner.query(
      `INSERT INTO "settings" ("key", "value", "description") VALUES
       ('payments.pending_expiry_minutes', '60', 'Minutes before an unconfirmed payment expires (PAY-10)'),
       ('payments.max_per_day', '5', 'Most PAID + PENDING purchases per member in any 24 hours (PAY-12)')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "settings" WHERE "key" IN ('payments.pending_expiry_minutes', 'payments.max_per_day')`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallet_transactions" DROP CONSTRAINT "fk_wallet_transactions_payment"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" DROP CONSTRAINT "fk_payments_package"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" DROP CONSTRAINT "fk_payments_user"`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallet_transactions" DROP CONSTRAINT "UQ_36880c44e3b71ac576c560e9ee3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallet_transactions" DROP COLUMN "payment_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_payments_status_expires"`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_payments_user_created"`);
    await queryRunner.query(`DROP TABLE "payments"`);
    await queryRunner.query(`DROP TABLE "point_packages"`);
  }
}
