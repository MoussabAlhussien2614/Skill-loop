import { Test, type TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppException } from '../src/common/app.exception.js';
import { MailService } from '../src/mail/mail.service.js';
import { GiftGrant } from '../src/wallet/gift-grant.entity.js';
import { GiftsService } from '../src/wallet/gifts.service.js';
import { WalletTransaction } from '../src/wallet/wallet-transaction.entity.js';
import { WalletModule } from '../src/wallet/wallet.module.js';
import { WalletService } from '../src/wallet/wallet.service.js';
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
  let wallet: WalletService;
  const send = vi.fn().mockResolvedValue(undefined);

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [testDatabaseModule(), WalletModule],
    })
      .overrideProvider(MailService)
      .useValue({ send })
      .compile();
    dataSource = moduleRef.get(DataSource);
    gifts = moduleRef.get(GiftsService);
    wallet = moduleRef.get(WalletService);
  });

  afterAll(() => moduleRef.close());

  beforeEach(async () => {
    await resetDatabase(dataSource);
    send.mockClear();
  });

  const transactions = (userId: string) =>
    dataSource
      .getRepository(WalletTransaction)
      .find({ where: { userId }, order: { createdAt: 'ASC' } });

  describe('welcome points (3.5)', () => {
    it('gives 150 points to a member with a verified email and a phone, in one go', async () => {
      const user = await insertUser(dataSource);

      const outcome = await gifts.grantWelcomeIfEligible(user.id);

      expect(outcome).toMatchObject({ granted: true, points: 150 });
      const after = await reloadUser(dataSource, user.id);
      expect(after.pointsAvailable).toBe(150);
      expect(after.welcomeGrantedAt).toBeInstanceOf(Date);
      expect(await transactions(user.id)).toMatchObject([
        {
          type: 'WELCOME_BONUS',
          availableChange: 150,
          heldChange: 0,
          availableAfter: 150,
          heldAfter: 0,
        },
      ]);
      expect(
        await dataSource.getRepository(GiftGrant).findBy({ userId: user.id }),
      ).toMatchObject([{ type: 'WELCOME', phone: user.phone, points: 150 }]);
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: user.email,
          template: 'WELCOME_POINTS',
          data: { points: 150 },
        }),
      );
    });

    it('gives nothing before the email is verified, or without a phone', async () => {
      const unverified = await insertUser(dataSource, {
        emailVerifiedAt: null,
      });
      const noPhone = await insertUser(dataSource, { phone: null });

      expect(await gifts.grantWelcomeIfEligible(unverified.id)).toEqual({
        granted: false,
        reason: 'EMAIL_NOT_VERIFIED',
      });
      expect(await gifts.grantWelcomeIfEligible(noPhone.id)).toEqual({
        granted: false,
        reason: 'PHONE_REQUIRED',
      });
      expect(
        (await reloadUser(dataSource, unverified.id)).pointsAvailable,
      ).toBe(0);
      expect((await reloadUser(dataSource, noPhone.id)).pointsAvailable).toBe(
        0,
      );
      expect(await dataSource.getRepository(WalletTransaction).count()).toBe(0);
      expect(send).not.toHaveBeenCalled();
    });

    it('gives the points later, once the missing condition is met (Google user adds a phone)', async () => {
      const user = await insertUser(dataSource, { phone: null });
      expect((await gifts.grantWelcomeIfEligible(user.id)).granted).toBe(false);

      await dataSource
        .getRepository('users')
        .update({ id: user.id }, { phone: newPhone() });

      expect(await gifts.grantWelcomeIfEligible(user.id)).toMatchObject({
        granted: true,
        points: 150,
      });
    });

    it('is safe to call again: once per account', async () => {
      const user = await insertUser(dataSource);
      await gifts.grantWelcomeIfEligible(user.id);

      expect(await gifts.grantWelcomeIfEligible(user.id)).toEqual({
        granted: false,
        reason: 'ALREADY_GRANTED',
      });
      expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(150);
      expect(await transactions(user.id)).toHaveLength(1);
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('gives exactly one grant when called many times at once', async () => {
      const user = await insertUser(dataSource);

      const outcomes = await Promise.all(
        Array.from({ length: 5 }, () => gifts.grantWelcomeIfEligible(user.id)),
      );

      expect(outcomes.filter((o) => o.granted)).toHaveLength(1);
      expect((await reloadUser(dataSource, user.id)).pointsAvailable).toBe(150);
    });

    it('is once per phone number: a new account with an old phone gets nothing', async () => {
      const first = await insertUser(dataSource);
      const oldPhone = first.phone!;
      await gifts.grantWelcomeIfEligible(first.id);
      // the first account moves to a new number; the old one is reused by a new account
      await dataSource
        .getRepository('users')
        .update({ id: first.id }, { phone: newPhone() });
      const second = await insertUser(dataSource, { phone: oldPhone });

      expect(await gifts.grantWelcomeIfEligible(second.id)).toEqual({
        granted: false,
        reason: 'PHONE_ALREADY_USED',
      });
      expect((await reloadUser(dataSource, second.id)).pointsAvailable).toBe(0);
      expect(
        (await reloadUser(dataSource, second.id)).welcomeGrantedAt,
      ).toBeNull();
    });

    it('gives nothing for an unknown user', async () => {
      expect(
        await gifts.grantWelcomeIfEligible(
          '00000000-0000-4000-8000-000000000000',
        ),
      ).toEqual({
        granted: false,
        reason: 'USER_NOT_FOUND',
      });
    });
  });

  describe('first published service bonus (3.8)', () => {
    it('gives 80 points once per account', async () => {
      const user = await insertUser(dataSource);

      expect(await gifts.grantFirstServiceIfEligible(user.id)).toMatchObject({
        granted: true,
        points: 80,
      });
      expect(await gifts.grantFirstServiceIfEligible(user.id)).toEqual({
        granted: false,
        reason: 'ALREADY_GRANTED',
      });

      const after = await reloadUser(dataSource, user.id);
      expect(after.pointsAvailable).toBe(80);
      expect(after.firstServiceBonusAt).toBeInstanceOf(Date);
      expect(await transactions(user.id)).toMatchObject([
        { type: 'FIRST_SERVICE_BONUS', availableChange: 80 },
      ]);
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({ template: 'FIRST_SERVICE_POINTS' }),
      );
    });

    it('is once per phone number, independently of the welcome gift', async () => {
      const first = await insertUser(dataSource);
      const oldPhone = first.phone!;
      await gifts.grantWelcomeIfEligible(first.id);
      await gifts.grantFirstServiceIfEligible(first.id);
      await dataSource
        .getRepository('users')
        .update({ id: first.id }, { phone: newPhone() });
      const second = await insertUser(dataSource, { phone: oldPhone });

      expect(await gifts.grantFirstServiceIfEligible(second.id)).toEqual({
        granted: false,
        reason: 'PHONE_ALREADY_USED',
      });
      // first account: 150 + 80 on one phone is fine, they are different gift types
      expect((await reloadUser(dataSource, first.id)).pointsAvailable).toBe(
        230,
      );
    });
  });

  describe('verified badge bonus (3.8, VER-R2)', () => {
    it('gives 100 points the first time only, inside the caller transaction', async () => {
      const user = await insertUser(dataSource);

      const first = await dataSource.transaction((m) =>
        gifts.grantBadgeBonusIfEligible(m, user.id),
      );
      const second = await dataSource.transaction((m) =>
        gifts.grantBadgeBonusIfEligible(m, user.id),
      );

      expect(first).toMatchObject({ granted: true, points: 100 });
      expect(second).toEqual({ granted: false, reason: 'ALREADY_GRANTED' });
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
      expect(error.getResponse()).toEqual({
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

  it('the database refuses a second gift of the same type for one account, even if code forgets (ERD 9)', async () => {
    const user = await insertUser(dataSource);
    const row = {
      userId: user.id,
      type: 'WELCOME_BONUS' as const,
      availableChange: 150,
      heldChange: 0,
      availableAfter: 150,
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
    await gifts.grantWelcomeIfEligible(a.id);
    await gifts.grantFirstServiceIfEligible(a.id);
    await gifts.grantWelcomeIfEligible(b.id);

    expect(await gifts.totals()).toEqual({ thisMonth: 380, total: 380 });
    expect(await gifts.totals(new Date('2099-01-15T00:00:00Z'))).toEqual({
      thisMonth: 0,
      total: 380,
    });
  });
});
