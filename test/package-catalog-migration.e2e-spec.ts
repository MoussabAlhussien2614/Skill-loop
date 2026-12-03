import { Test, type TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { PackageCatalogDesign1796295176670 } from '../src/database/migrations/1796295176670-PackageCatalogDesign.js';
import { Payment } from '../src/payments/payment.entity.js';
import { PointPackage } from '../src/payments/point-package.entity.js';
import {
  GROWTH_PACKAGE,
  SEEDED_PACKAGES,
  STARTER_PACKAGE,
  restoreSeededPackages,
} from './helpers/point-packages.js';
import {
  insertUser,
  resetDatabase,
  testDatabaseModule,
} from './helpers/test-db.js';

const HOUR_MS = 60 * 60 * 1000;

const OLD_CATALOG = [
  ['STARTER', 220, 2000],
  ['GROWTH', 400, 3500],
  ['SCALE', 600, 5000],
];
const NEW_CATALOG = [
  ['STARTER', 150, 1500],
  ['GROWTH', 300, 2500],
  ['SCALE', 600, 4500],
];

describe('PackageCatalogDesign migration (real database)', () => {
  let moduleRef: TestingModule;
  let dataSource: DataSource;
  const migration = new PackageCatalogDesign1796295176670();

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [testDatabaseModule()],
    }).compile();
    dataSource = moduleRef.get(DataSource);
  });

  afterAll(async () => {
    await restoreSeededPackages(dataSource);
    await moduleRef.close();
  });

  beforeEach(async () => {
    await resetDatabase(dataSource);
    await restoreSeededPackages(dataSource);
  });

  async function run(step: 'up' | 'down') {
    const queryRunner = dataSource.createQueryRunner();
    try {
      await migration[step](queryRunner);
    } finally {
      await queryRunner.release();
    }
  }

  const catalog = async () =>
    (
      await dataSource
        .getRepository(PointPackage)
        .find({ order: { sortOrder: 'ASC' } })
    ).map(
      ({
        id,
        code,
        nameAr,
        nameEn,
        points,
        priceCents,
        currency,
        sortOrder,
        isActive,
      }) => ({
        id,
        code,
        nameAr,
        nameEn,
        points,
        priceCents,
        currency,
        sortOrder,
        isActive,
      }),
    );

  const prices = async () =>
    (await catalog()).map((p) => [p.code, p.points, p.priceCents]);

  it('up/down/up: down puts back 220/$20, 400/$35, 600/$50; up sets 150/$15, 300/$25, 600/$45; ids, names and order stay', async () => {
    const final = SEEDED_PACKAGES.map((p) => ({
      ...p,
      currency: 'USD',
      isActive: true,
    }));

    await run('down');
    expect(await prices()).toEqual(OLD_CATALOG);

    await run('up');
    expect(await prices()).toEqual(NEW_CATALOG);
    expect(await catalog()).toEqual(final);

    await run('down');
    expect(await prices()).toEqual(OLD_CATALOG);
    await run('up');
    expect(await catalog()).toEqual(final);
  });

  it('keeps an inactive package inactive (only points and price change)', async () => {
    await run('down');
    await dataSource
      .getRepository(PointPackage)
      .update({ code: 'GROWTH' }, { isActive: false });

    await run('up');

    expect(
      await dataSource
        .getRepository(PointPackage)
        .findOneByOrFail({ code: 'GROWTH' }),
    ).toMatchObject({
      id: GROWTH_PACKAGE.id,
      points: 300,
      priceCents: 2500,
      isActive: false,
    });
  });

  it('does not touch payments made before it: their snapshot stays', async () => {
    await run('down');
    const user = await insertUser(dataSource);
    const repo = dataSource.getRepository(Payment);
    const now = Date.now();
    await repo.save([
      repo.create({
        userId: user.id,
        packageId: STARTER_PACKAGE.id,
        points: 220,
        priceCents: 2000,
        currency: 'USD',
        status: 'PAID',
        gateway: 'fake',
        termsAcceptedAt: new Date(now),
        expiresAt: new Date(now + HOUR_MS),
        paidAt: new Date(now),
      }),
      repo.create({
        userId: user.id,
        packageId: GROWTH_PACKAGE.id,
        points: 400,
        priceCents: 3500,
        currency: 'USD',
        status: 'PENDING',
        gateway: 'fake',
        termsAcceptedAt: new Date(now),
        expiresAt: new Date(now + HOUR_MS),
      }),
    ]);
    const snapshot = async () =>
      (
        await repo.find({
          where: { userId: user.id },
          order: { points: 'ASC' },
        })
      ).map(
        ({
          id,
          packageId,
          points,
          priceCents,
          currency,
          status,
          updatedAt,
        }) => ({
          id,
          packageId,
          points,
          priceCents,
          currency,
          status,
          updatedAt,
        }),
      );
    const before = await snapshot();
    expect(before.map((p) => [p.points, p.priceCents])).toEqual([
      [220, 2000],
      [400, 3500],
    ]);

    await run('up');

    expect(await prices()).toEqual(NEW_CATALOG);
    expect(await snapshot()).toEqual(before); // same values, row not even updated
  });
});
