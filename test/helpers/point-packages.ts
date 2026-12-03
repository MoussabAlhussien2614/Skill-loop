import { In, Not, type DataSource } from 'typeorm';
import { PointPackage } from '../../src/payments/point-package.entity.js';

/**
 * The points packages as the migrations leave them: seeded by
 * Payments1796030681398, priced by PackageCatalogDesign1796295176670.
 * test/package-catalog-migration.e2e-spec.ts checks the migration gives exactly these.
 */
// prettier-ignore
export const SEEDED_PACKAGES = [
  { id: '7a1e5c00-0000-4000-8000-000000000001', code: 'STARTER', nameAr: 'باقة البداية', nameEn: 'Starter', points: 150, priceCents: 1500, sortOrder: 1 },
  { id: '7a1e5c00-0000-4000-8000-000000000002', code: 'GROWTH', nameAr: 'باقة النمو', nameEn: 'Growth', points: 300, priceCents: 2500, sortOrder: 2 },
  { id: '7a1e5c00-0000-4000-8000-000000000003', code: 'SCALE', nameAr: 'باقة التوسّع', nameEn: 'Scale', points: 600, priceCents: 4500, sortOrder: 3 },
] as const;

export const [STARTER_PACKAGE, GROWTH_PACKAGE, SCALE_PACKAGE] = SEEDED_PACKAGES;

/**
 * Packages survive resetDatabase: drops the ones a test created and puts the
 * seeded ones back as the migrations leave them.
 */
export async function restoreSeededPackages(
  dataSource: DataSource,
): Promise<void> {
  const packages = dataSource.getRepository(PointPackage);
  const codes = SEEDED_PACKAGES.map((p) => p.code);
  await packages.delete({ code: Not(In(codes)) });
  for (const { code, points, priceCents, sortOrder } of SEEDED_PACKAGES) {
    await packages.update(
      { code },
      { points, priceCents, sortOrder, currency: 'USD', isActive: true },
    );
  }
}
