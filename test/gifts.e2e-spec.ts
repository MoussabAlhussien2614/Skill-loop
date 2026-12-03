import { Test, type TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppException } from '../src/common/app.exception.js';
import { GiftGrant } from '../src/wallet/gift-grant.entity.js';
import { GiftsService } from '../src/wallet/gifts.service.js';
import { WalletTransaction } from '../src/wallet/wallet-transaction.entity.js';
import { WalletModule } from '../src/wallet/wallet.module.js';
import { WalletService } from '../src/wallet/wallet.service.js';
import { WelcomeService } from '../src/wallet/welcome.service.js';
import {
  insertUser,
  newPhone,
  reloadUser,
  resetDatabase,
  testDatabaseModule,
} from './helpers/test-db.js';

describe('Gift points and wallet (real database)', () => {
  let moduleRef: TestingModule;
  let dataSource: DataSource;
  let gifts: GiftsService;
  let welcome: WelcomeService;
  let wallet: WalletService;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [testDatabaseModule(), WalletModule],
    }).compile();
    dataSource = moduleRef.get(DataSource);
    gifts = moduleRef.get(GiftsService);
    welcome = moduleRef.get(WelcomeService);
    wallet = moduleRef.get(WalletService);
  });

  afterAll(() => moduleRef.close());

  beforeEach(() => resetDatabase(dataSource));

  const transactions = (userId: string) =>
    dataSource
      .getRepository(WalletTransaction)
      .find({ where: { userId }, order: { createdAt: 'ASC' } });

  /** The gifts run inside the caller's transaction, as the services module will call them. */
  const firstService = (userId: string) =>
    dataSource.transaction((m) => gifts.grantFirstServiceIfEligible(m, userId));
  const badgeBonus = (userId: string) =>
    dataSource.transaction((m) => gifts.grantBadgeBonusIfEligible(m, userId));

  /** Moves a member to a new phone, freeing the old one for another account. */
  const changePhone = (userId: string) =>
    dataSource
      .getRepository('users')
      .update({ id: userId }, { phone: newPhone() });

  describe('first published service bonus (3.8, SRV-12)', () => {
    it('gives 80 points once per account, in the caller transaction', async () => {
      const user = await insertUser(dataSource);

      expect(await firstService(user.id)).toMatchObject({
        granted: true,
        points: 80,
      });
      expect(await firstService(user.id)).toEqual({
        granted: false,
        reason: 'ALREADY_GRANTED',
      });

      const after = await reloadUser(dataSource, user.id);
      expect(after.pointsAvailable).toBe(80);
      expect(after.firstServiceBonusAt).toBeInstanceOf(Date);
      expect(await transactions(user.id)).toMatchObject([
        {
          type: 'FIRST_SERVICE_BONUS',
          availableChange: 80,
          availableAfter: 80,
          heldChange: 0,
        },
      ]);
      expect(
        await dataSource.getRepository(GiftGrant).findBy({ userId: user.id }),
      ).toMatchObject([
        { type: 'FIRST_SERVICE', phone: user.phone, points: 80 },
      ]);
    });

    it('is once per phone number: a new account with an old phone gets nothing', async () => {
      const first = await insertUser(dataSource);
      const oldPhone = first.phone!;
      await firstService(first.id);
      await changePhone(first.id);
      const second = await insertUser(dataSource, { phone: oldPhone });

      expect(await firstService(second.id)).toEqual({
        granted: false,
        reason: 'PHONE_ALREADY_USED',
      });
      expect((await reloadUser(dataSource, second.id)).pointsAvailable).toBe(0);
    });

    it('gives nothing to a member who is not verified', async () => {
      const unverified = await insertUser(dataSource, {
        emailVerifiedAt: null,
      });
      const noPhone = await insertUser(dataSource, { phone: null });

      expect(await firstService(unverified.id)).toEqual({
        granted: false,
        reason: 'EMAIL_NOT_VERIFIED',
      });
      expect(await firstService(noPhone.id)).toEqual({
        granted: false,
        reason: 'PHONE_REQUIRED',
      });
    });

    it('gives exactly one grant when called many times at once', async () => {
      const user = await insertUser(dataSource);

      const outcomes = await Promise.all(
        Array.from({ length: 5 }, () => firstService(user.id)),
      );

      expect(outcomes.filter((o) => o.granted)).toHaveLength(1);
      expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(80);
    });

    it('is independent of the welcome gift on the same phone', async () => {
      const user = await insertUser(dataSource);

      await dataSource.transaction((m) => welcome.grantIfEligible(m, user.id));
      await firstService(user.id);

      expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(230); // 150 + 80
    });
  });

  describe('welcome gift (WelcomeService, 3.5)', () => {
    it('is once per phone number across accounts', async () => {
      const first = await insertUser(dataSource);
      const oldPhone = first.phone!;
      expect(
        await dataSource.transaction((m) =>
          welcome.grantIfEligible(m, first.id),
        ),
      ).toBe(150);
      await changePhone(first.id);
      const second = await insertUser(dataSource, { phone: oldPhone });

      expect(
        await dataSource.transaction((m) =>
          welcome.grantIfEligible(m, second.id),
        ),
      ).toBeNull();
      expect((await reloadUser(dataSource, second.id)).pointsAvailable).toBe(0);
    });

    it('changes the balance only through WalletService.apply (WAL-R3)', async () => {
      const user = await insertUser(dataSource, {
        pointsAvailable: 10,
        pointsHeld: 7,
      });
      const apply = vi.spyOn(wallet, 'apply');

      try {
        expect(
          await dataSource.transaction((m) =>
            welcome.grantIfEligible(m, user.id),
          ),
        ).toBe(150);
        expect(apply).toHaveBeenCalledTimes(1);
        expect(apply).toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({
            userId: user.id,
            type: 'WELCOME_BONUS',
            availableChange: 150,
          }),
        );

        // Asking again grants nothing and never reaches the wallet.
        expect(
          await dataSource.transaction((m) =>
            welcome.grantIfEligible(m, user.id),
          ),
        ).toBeNull();
        expect(apply).toHaveBeenCalledTimes(1);
      } finally {
        apply.mockRestore();
      }

      const after = await reloadUser(dataSource, user.id);
      expect(after.pointsAvailable).toBe(160);
      expect(after.pointsHeld).toBe(7);
      expect(after.welcomeGrantedAt).toBeInstanceOf(Date);
      expect(await transactions(user.id)).toMatchObject([
        {
          type: 'WELCOME_BONUS',
          availableChange: 150,
          heldChange: 0,
          availableAfter: 160,
          heldAfter: 7,
        },
      ]);
    });

    it('is undone with the caller transaction when that fails (WAL-R4)', async () => {
      const user = await insertUser(dataSource);

      await expect(
        dataSource.transaction(async (m) => {
          await welcome.grantIfEligible(m, user.id);
          throw new Error('signup failed after the welcome gift');
        }),
      ).rejects.toThrow('signup failed');

      const after = await reloadUser(dataSource, user.id);
      expect(after.pointsAvailable).toBe(0);
      expect(after.welcomeGrantedAt).toBeNull();
      expect(await transactions(user.id)).toHaveLength(0);
      expect(await dataSource.getRepository(GiftGrant).count()).toBe(0);
      // The phone is still free to receive the gift.
      expect(
        await dataSource.transaction((m) =>
          welcome.grantIfEligible(m, user.id),
        ),
      ).toBe(150);
    });
  });

  describe('verified badge bonus (3.8, VER-R2)', () => {
    it('gives 100 points the first time only', async () => {
      const user = await insertUser(dataSource);

      expect(await badgeBonus(user.id)).toMatchObject({
        granted: true,
        points: 100,
      });
      expect(await badgeBonus(user.id)).toEqual({
        granted: false,
        reason: 'ALREADY_GRANTED',
      });

      const after = await reloadUser(dataSource, user.id);
      expect(after.pointsAvailable).toBe(100);
      expect(after.badgeBonusGrantedAt).toBeInstanceOf(Date);
    });

    it('is undone with the caller transaction when that fails (WAL-R4)', async () => {
      const user = await insertUser(dataSource);

      await expect(
        dataSource.transaction(async (m) => {
          await gifts.grantBadgeBonusIfEligible(m, user.id);
          throw new Error('approval failed after the bonus');
        }),
      ).rejects.toThrow('approval failed');

      const after = await reloadUser(dataSource, user.id);
      expect(after.pointsAvailable).toBe(0);
      expect(after.badgeBonusGrantedAt).toBeNull();
      expect(await transactions(user.id)).toHaveLength(0);
    });
  });

  describe('WalletService.apply', () => {
    it('refuses to run outside a database transaction', async () => {
      const user = await insertUser(dataSource);
      await expect(
        wallet.apply(dataSource.manager, {
          userId: user.id,
          type: 'ADMIN_ADJUSTMENT',
          availableChange: 5,
        }),
      ).rejects.toThrow('inside a database transaction');
    });

    it('never lets the balance go below 0: INSUFFICIENT_POINTS with pointsNeeded', async () => {
      const user = await insertUser(dataSource, { pointsAvailable: 90 });

      const error = (await dataSource
        .transaction((m) =>
          wallet.apply(m, {
            userId: user.id,
            type: 'BOOKING_HOLD',
            availableChange: -200,
            heldChange: 200,
          }),
        )
        .catch((e: unknown) => e)) as AppException;

      expect(error).toBeInstanceOf(AppException);
      expect(error.getStatus()).toBe(422);
      expect(error.getResponse()).toMatchObject({
        code: 'INSUFFICIENT_POINTS',
        message: "You don't have enough points",
        details: [
          {
            field: 'pointsNeeded',
            message: 'You need 110 more points',
            value: 110,
          },
        ],
      });
      const after = await reloadUser(dataSource, user.id);
      expect([after.pointsAvailable, after.pointsHeld]).toEqual([90, 0]);
      expect(await transactions(user.id)).toHaveLength(0);
    });

    it('rejects decimal points (WAL-R1)', async () => {
      const user = await insertUser(dataSource);
      await expect(
        dataSource.transaction((m) =>
          wallet.apply(m, {
            userId: user.id,
            type: 'ADMIN_ADJUSTMENT',
            availableChange: 1.5,
          }),
        ),
      ).rejects.toThrow('integers');
    });
  });

  it('the database refuses a second gift of the same type for one account (ERD 9)', async () => {
    const user = await insertUser(dataSource);
    const row = {
      userId: user.id,
      type: 'FIRST_SERVICE_BONUS' as const,
      availableChange: 80,
      heldChange: 0,
      availableAfter: 80,
      heldAfter: 0,
    };
    await dataSource.getRepository(WalletTransaction).insert(row);

    await expect(
      dataSource.getRepository(WalletTransaction).insert(row),
    ).rejects.toMatchObject({
      driverError: expect.objectContaining({ code: '23505' }),
    });
  });

  it('totals the gift points for the dashboard', async () => {
    const a = await insertUser(dataSource);
    const b = await insertUser(dataSource);
    await dataSource.transaction((m) => welcome.grantIfEligible(m, a.id));
    await firstService(a.id);
    await badgeBonus(b.id);

    expect(await gifts.totals()).toEqual({ thisMonth: 330, total: 330 });
    expect(await gifts.totals(new Date('2099-01-15T00:00:00Z'))).toEqual({
      thisMonth: 0,
      total: 330,
    });
  });
});
