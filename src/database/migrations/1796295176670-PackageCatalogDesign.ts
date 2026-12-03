/**
 * The final points-package catalog (product decision, matches the frontend
 * design): Starter 150 = $15, Growth 300 = $25, Scale 600 = $45.
 *
 * Updates the 3 rows Payments1796030681398 seeded, found by their stable
 * `code`. Only points and price change: ids, names, currency, sort order and
 * the active flag stay. Payments keep their own snapshot (points, price_cents,
 * currency), so payments made before this migration are not touched.
 */
import { MigrationInterface, QueryRunner } from 'typeorm';

// prettier-ignore
const CATALOG = [
  // code, new points, new priceCents, old points, old priceCents
  ['STARTER', 150, 1500, 220, 2000],
  ['GROWTH', 300, 2500, 400, 3500],
  ['SCALE', 600, 4500, 600, 5000],
] as const;

export class PackageCatalogDesign1796295176670 implements MigrationInterface {
  name = 'PackageCatalogDesign1796295176670';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [code, points, priceCents] of CATALOG) {
      await setPackage(queryRunner, code, points, priceCents);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The values Payments1796030681398 seeded.
    for (const [code, , , points, priceCents] of CATALOG) {
      await setPackage(queryRunner, code, points, priceCents);
    }
  }
}

function setPackage(
  queryRunner: QueryRunner,
  code: string,
  points: number,
  priceCents: number,
): Promise<unknown> {
  return queryRunner.query(
    `UPDATE "point_packages" SET "points" = $2, "price_cents" = $3, "updated_at" = now() WHERE "code" = $1`,
    [code, points, priceCents],
  );
}
