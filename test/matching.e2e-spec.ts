import { Test, type TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { Booking } from '../src/bookings/booking.entity.js';
import type { BookingStatus } from '../src/bookings/bookings.constants.js';
import { Category } from '../src/categories/category.entity.js';
import { AppException } from '../src/common/app.exception.js';
import { MatchingModule } from '../src/matching/matching.module.js';
import type { MatchesQuery } from '../src/matching/matching.schemas.js';
import { MatchingService } from '../src/matching/matching.service.js';
import { Service } from '../src/services/service.entity.js';
import type { ServiceStatus } from '../src/services/services.constants.js';
import { User } from '../src/users/user.entity.js';
import { mailConfigModule } from './helpers/memory-mail.js';
import {
  insertUser,
  resetDatabase,
  testDatabaseModule,
} from './helpers/test-db.js';

const LANGUAGES = '5e0c7a10-0000-4000-8000-000000000001';
const PROGRAMMING = '5e0c7a10-0000-4000-8000-000000000002';
const DESIGN = '5e0c7a10-0000-4000-8000-000000000003';
const MUSIC = '5e0c7a10-0000-4000-8000-000000000005';
const COOKING = '5e0c7a10-0000-4000-8000-000000000006';
const OTHER = '5e0c7a10-0000-4000-8000-000000000010';

interface ServiceSpec {
  category?: string;
  price?: number;
  title?: string;
  description?: string;
  status?: ServiceStatus;
  customCategoryName?: string | null;
  /** Minutes before now; bigger = older. */
  ageMinutes?: number;
}

describe('Matching (real database)', () => {
  let moduleRef: TestingModule;
  let dataSource: DataSource;
  let matching: MatchingService;

  let samer: User; // the member looking for a swap
  let seller: User; // owns services that others book, to build booking history

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [mailConfigModule(), testDatabaseModule(), MatchingModule],
    }).compile();
    dataSource = moduleRef.get(DataSource);
    matching = moduleRef.get(MatchingService);
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  beforeEach(async () => {
    await resetDatabase(dataSource);
    samer = await insertUser(dataSource, {
      fullName: 'Samer',
      pointsAvailable: 90,
    });
    seller = await insertUser(dataSource, { fullName: 'Seller' });
  });

  // --- helpers ---------------------------------------------------------------

  /** An "Other" service needs its category_suggestions row (CAT-04, chk_services_other). */
  const suggestionFor = async (name: string): Promise<string> => {
    const [row] = (await dataSource.query(
      `INSERT INTO "category_suggestions" ("name", "normalized_name") VALUES ($1, $2)
       ON CONFLICT ("normalized_name") DO UPDATE SET "request_count" = "category_suggestions"."request_count" + 1
       RETURNING "id"`,
      [name.trim(), name.trim().toLowerCase()],
    )) as Array<{ id: string }>;
    return row.id;
  };

  let titleCounter = 0;
  const service = async (provider: User, spec: ServiceSpec = {}) => {
    titleCounter += 1;
    const repo = dataSource.getRepository(Service);
    const saved = await repo.save(
      repo.create({
        providerId: provider.id,
        categoryId: spec.category ?? LANGUAGES,
        customCategoryName: spec.customCategoryName ?? null,
        suggestionId: spec.customCategoryName
          ? await suggestionFor(spec.customCategoryName)
          : null,
        title: spec.title ?? `Service number ${titleCounter}`,
        description:
          spec.description ??
          'A service used by the matching tests, long enough.',
        type: 'SESSION',
        durationMinutes: 60,
        level: 'INTERMEDIATE',
        mode: 'ONLINE',
        pricePoints: spec.price ?? 100,
        suggestedPoints: spec.price ?? 100,
        status: spec.status ?? 'ACTIVE',
      }),
    );
    if (spec.ageMinutes !== undefined) {
      await dataSource.query(
        `UPDATE "services" SET "created_at" = now() - make_interval(mins => $2) WHERE "id" = $1`,
        [saved.id, spec.ageMinutes],
      );
    }
    return saved;
  };

  /** `receiver` booked a service of `seller` in `category` (a row, any status). */
  const booked = async (
    receiver: User,
    category: string,
    status: BookingStatus = 'COMPLETED',
    customCategoryName: string | null = null,
  ) => {
    const sold = await service(seller, { category, customCategoryName });
    const repo = dataSource.getRepository(Booking);
    await repo.save(
      repo.create({
        serviceId: sold.id,
        receiverId: receiver.id,
        providerId: seller.id,
        categoryId: category,
        serviceTitle: sold.title,
        serviceType: 'SESSION',
        durationMinutes: 60,
        pricePoints: sold.pricePoints,
        note: 'A booking row used by the matching tests.',
        status,
        expiresAt: new Date(Date.now() + 48 * 3600 * 1000),
      }),
    );
  };

  const member = (fullName: string, overrides: Partial<User> = {}) =>
    insertUser(dataSource, { fullName, ...overrides });

  const find = (
    who: User,
    query: Partial<MatchesQuery> & Pick<MatchesQuery, 'wantCategoryId'>,
  ) => matching.find(who.id, { page: 1, pageSize: 20, ...query });

  const byTitle = async (
    who: User,
    query: Partial<MatchesQuery> & Pick<MatchesQuery, 'wantCategoryId'>,
  ) => (await find(who, query)).data.map((m) => m.service.title);

  // --- the SRS example ---------------------------------------------------------

  it('SRS 8.3 example: Samer, 90 points, Languages + "English"', async () => {
    const logo = await service(samer, {
      category: DESIGN,
      price: 120,
      title: 'Logo design',
    });
    const landing = await service(samer, {
      category: PROGRAMMING,
      price: 185,
      title: 'Landing page',
    });
    const reem = await member('Reem');
    const omar = await member('Omar');
    const lina = await member('Lina');
    const hadi = await member('Hadi');
    await booked(reem, DESIGN);
    await booked(omar, PROGRAMMING, 'PENDING');
    await booked(lina, COOKING);
    await booked(hadi, DESIGN);
    // Newest first would put Hadi first: the groups must win.
    await service(reem, {
      price: 100,
      title: 'IELTS English speaking',
      ageMinutes: 40,
    });
    await service(omar, {
      price: 120,
      title: 'Business English',
      ageMinutes: 30,
    });
    await service(lina, {
      price: 80,
      title: 'English for beginners',
      ageMinutes: 20,
    });
    await service(hadi, {
      price: 80,
      title: 'French conversation',
      ageMinutes: 10,
    });

    const page = await find(samer, {
      wantCategoryId: LANGUAGES,
      keyword: 'english',
    });

    expect(page.meta).toEqual({ page: 1, pageSize: 20, total: 4 });
    expect(
      page.data.map((m) => ({
        title: m.service.title,
        keywordMatch: m.keywordMatch,
        isMutual: m.isMutual,
        isBalanced: m.isBalanced,
        swap: m.mySwapService?.id ?? null,
        pointsDifference: m.pointsDifference,
        canAfford: m.canAfford,
        pointsNeeded: m.pointsNeeded,
      })),
    ).toEqual([
      {
        title: 'IELTS English speaking',
        keywordMatch: true,
        isMutual: true,
        isBalanced: true,
        swap: logo.id,
        pointsDifference: -20,
        canAfford: false,
        pointsNeeded: 10,
      },
      {
        title: 'Business English',
        keywordMatch: true,
        isMutual: true,
        isBalanced: false,
        swap: landing.id,
        pointsDifference: -65,
        canAfford: false,
        pointsNeeded: 30,
      },
      {
        title: 'English for beginners',
        keywordMatch: true,
        isMutual: false,
        isBalanced: false,
        swap: null,
        pointsDifference: null,
        canAfford: true,
        pointsNeeded: 0,
      },
      {
        title: 'French conversation',
        keywordMatch: false,
        isMutual: true,
        isBalanced: false,
        swap: logo.id,
        pointsDifference: -40,
        canAfford: true,
        pointsNeeded: 0,
      },
    ]);
    expect(page.data[0].mySwapService).toEqual({
      id: logo.id,
      title: 'Logo design',
      pricePoints: 120,
    });
    expect(page.data[0].service).toMatchObject({
      pricePoints: 100,
      category: { id: LANGUAGES },
      provider: { id: reem.id, fullName: 'Reem' },
    });
  });

  // --- candidates --------------------------------------------------------------

  describe('candidates (step 2)', () => {
    it('only ACTIVE services of ACTIVE providers in the wanted category, never my own', async () => {
      const reem = await member('Reem');
      const banned = await member('Banned', { status: 'SUSPENDED' });
      await service(reem, { title: 'Visible one' });
      await service(reem, { title: 'Paused one', status: 'PAUSED' });
      await service(reem, { title: 'Other category', category: MUSIC });
      await service(banned, { title: 'Suspended provider' });
      await service(samer, { title: 'My own' });

      expect(await byTitle(samer, { wantCategoryId: LANGUAGES })).toEqual([
        'Visible one',
      ]);
    });

    it('400 VALIDATION_ERROR on wantCategoryId for an unknown or deactivated category', async () => {
      const unknown = await find(samer, {
        wantCategoryId: crypto.randomUUID(),
      }).catch((e: unknown) => e);
      expect(unknown).toBeInstanceOf(AppException);
      expect((unknown as AppException).getStatus()).toBe(400);
      expect((unknown as AppException).getResponse()).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [{ field: 'wantCategoryId' }],
      });

      const categories = dataSource.getRepository(Category);
      await categories.update({ id: MUSIC }, { isActive: false });
      try {
        await expect(find(samer, { wantCategoryId: MUSIC })).rejects.toThrow(
          AppException,
        );
      } finally {
        await categories.update({ id: MUSIC }, { isActive: true });
      }
    });

    it('a member with no services still gets the whole category, never mutual', async () => {
      const reem = await member('Reem');
      await booked(reem, DESIGN);
      await service(reem, { title: 'IELTS' });

      const page = await find(samer, { wantCategoryId: LANGUAGES });
      expect(page.data).toHaveLength(1);
      expect(page.data[0]).toMatchObject({
        isMutual: false,
        isBalanced: false,
        mySwapService: null,
        pointsDifference: null,
      });
    });
  });

  // --- keyword -----------------------------------------------------------------

  describe('keyword (step 3)', () => {
    it('matches title or description, any case; the rest of the category still shows below', async () => {
      const reem = await member('Reem');
      await service(reem, { title: 'Newest, no match', ageMinutes: 1 });
      await service(reem, {
        title: 'Spanish basics',
        description: 'We read IELTS-style texts in every lesson, slowly.',
        ageMinutes: 2,
      });
      await service(reem, { title: 'ielts speaking', ageMinutes: 3 });

      const page = await find(samer, {
        wantCategoryId: LANGUAGES,
        keyword: 'IELTS',
      });
      expect(page.data.map((m) => [m.service.title, m.keywordMatch])).toEqual([
        ['Spanish basics', true],
        ['ielts speaking', true],
        ['Newest, no match', false],
      ]);
      expect(page.meta.total).toBe(3);
    });

    it('% and _ in the keyword are plain characters; no keyword means keywordMatch false', async () => {
      const reem = await member('Reem');
      await service(reem, { title: '100% spoken English course' });
      await service(reem, { title: 'abc of grammar, step by step' });

      const percent = await find(samer, {
        wantCategoryId: LANGUAGES,
        keyword: '0%',
      });
      expect(
        percent.data.filter((m) => m.keywordMatch).map((m) => m.service.title),
      ).toEqual(['100% spoken English course']);
      const underscore = await find(samer, {
        wantCategoryId: LANGUAGES,
        keyword: 'a_c',
      });
      expect(underscore.data.some((m) => m.keywordMatch)).toBe(false);

      const none = await find(samer, { wantCategoryId: LANGUAGES });
      expect(none.data.map((m) => m.keywordMatch)).toEqual([false, false]);
    });
  });

  // --- perfect swap --------------------------------------------------------------

  describe('perfect swap (steps 4, 5)', () => {
    it.each<BookingStatus>([
      'PENDING',
      'ACCEPTED',
      'DELIVERED',
      'COMPLETED',
      'DISPUTED',
      'RESOLVED',
    ])(
      'true when the provider booked in my category as a receiver (%s)',
      async (status) => {
        await service(samer, { category: DESIGN, price: 100 });
        const reem = await member('Reem');
        await booked(reem, DESIGN, status);
        await service(reem);

        const [match] = (await find(samer, { wantCategoryId: LANGUAGES })).data;
        expect(match.isMutual).toBe(true);
      },
    );

    it('false when their only bookings there are DECLINED or CANCELLED, are in a category I do not offer, or are as a provider', async () => {
      await service(samer, { category: DESIGN });
      const declined = await member('Declined');
      await booked(declined, DESIGN, 'DECLINED');
      await booked(declined, DESIGN, 'CANCELLED');
      await service(declined, { title: 'Declined only' });
      const elsewhere = await member('Elsewhere');
      await booked(elsewhere, COOKING);
      await service(elsewhere, { title: 'Cooking booker' });
      const providerOnly = await member('Provider only');
      // Samer booked from them: they were the provider, which says nothing about their wants.
      const theirs = await service(providerOnly, {
        category: DESIGN,
        title: 'Provider only',
      });
      const repo = dataSource.getRepository(Booking);
      await repo.save(
        repo.create({
          serviceId: theirs.id,
          receiverId: samer.id,
          providerId: providerOnly.id,
          categoryId: DESIGN,
          serviceTitle: theirs.title,
          serviceType: 'SESSION',
          durationMinutes: 60,
          pricePoints: 100,
          note: 'A booking row used by the matching tests.',
          status: 'COMPLETED',
          expiresAt: new Date(),
        }),
      );
      await service(providerOnly, { title: 'Their languages one' });

      const page = await find(samer, { wantCategoryId: LANGUAGES });
      expect(page.data.map((m) => m.isMutual)).toEqual([false, false, false]);
    });

    it('my services in a deactivated category or not ACTIVE are not offered', async () => {
      await service(samer, { category: DESIGN, status: 'PAUSED' });
      await service(samer, { category: MUSIC });
      const reem = await member('Reem');
      await booked(reem, DESIGN);
      await booked(reem, MUSIC);
      await service(reem);

      const categories = dataSource.getRepository(Category);
      await categories.update({ id: MUSIC }, { isActive: false });
      try {
        const [match] = (await find(samer, { wantCategoryId: LANGUAGES })).data;
        expect(match.isMutual).toBe(false);
      } finally {
        await categories.update({ id: MUSIC }, { isActive: true });
      }
    });

    it('"Other": only the same custom name counts (trimmed, any case)', async () => {
      const guitar = await service(samer, {
        category: OTHER,
        customCategoryName: 'Guitar',
        price: 100,
      });
      const sameName = await member('Same name');
      await booked(sameName, OTHER, 'COMPLETED', '  guitar ');
      await service(sameName, { title: 'Same name' });
      const otherName = await member('Other name');
      await booked(otherName, OTHER, 'COMPLETED', 'Cooking');
      await service(otherName, { title: 'Other name' });

      const page = await find(samer, { wantCategoryId: LANGUAGES });
      const swaps = Object.fromEntries(
        page.data.map((m) => [m.service.title, m.mySwapService?.id ?? null]),
      );
      expect(swaps).toEqual({ 'Same name': guitar.id, 'Other name': null });
    });

    it('mySwapService: the closest price; when two are equally close, the higher one', async () => {
      await service(samer, { category: DESIGN, price: 60, title: 'Far' });
      await service(samer, { category: DESIGN, price: 90, title: 'Lower tie' });
      const higher = await service(samer, {
        category: PROGRAMMING,
        price: 110,
        title: 'Higher tie',
      });
      await service(samer, {
        category: MUSIC,
        price: 100,
        title: 'Not booked',
      });
      const reem = await member('Reem');
      await booked(reem, DESIGN);
      await booked(reem, PROGRAMMING);
      await service(reem, { price: 100 });

      const [match] = (await find(samer, { wantCategoryId: LANGUAGES })).data;
      expect(match.mySwapService).toEqual({
        id: higher.id,
        title: 'Higher tie',
        pricePoints: 110,
      });
      expect(match.pointsDifference).toBe(-10);
    });
  });

  // --- balanced and points -----------------------------------------------------

  describe('balanced (step 6) and the points picture (step 7)', () => {
    /** One mutual result priced `theirs` against my only service priced `mine`. */
    const pair = async (theirs: number, mine: number) => {
      await resetDatabase(dataSource);
      samer = await insertUser(dataSource, {
        fullName: 'Samer',
        pointsAvailable: 90,
      });
      seller = await insertUser(dataSource, { fullName: 'Seller' });
      await service(samer, { category: DESIGN, price: mine });
      const reem = await member('Reem');
      await booked(reem, DESIGN);
      await service(reem, { price: theirs });
      return (await find(samer, { wantCategoryId: LANGUAGES })).data[0];
    };

    it('balanced at exactly 20% of the higher price, not one point past it, in both directions', async () => {
      expect((await pair(100, 125)).isBalanced).toBe(true); // 25 <= 25
      expect((await pair(100, 126)).isBalanced).toBe(false); // 26 > 25.2
      expect((await pair(125, 100)).isBalanced).toBe(true);
      expect((await pair(126, 100)).isBalanced).toBe(false);
      const exact = await pair(100, 100);
      expect(exact).toMatchObject({ isBalanced: true, pointsDifference: 0 });
    });

    it('pointsDifference = theirs − mine: positive when I pay more than I would earn', async () => {
      expect((await pair(150, 140)).pointsDifference).toBe(10);
      expect((await pair(100, 120)).pointsDifference).toBe(-20);
    });

    it('canAfford and pointsNeeded: exactly enough, short, and no points at all', async () => {
      const reem = await member('Reem');
      await service(reem, { price: 90, title: 'Exactly 90', ageMinutes: 3 });
      await service(reem, { price: 100, title: 'Costs 100', ageMinutes: 2 });

      const page = await find(samer, { wantCategoryId: LANGUAGES });
      expect(
        page.data.map((m) => [m.service.title, m.canAfford, m.pointsNeeded]),
      ).toEqual([
        ['Costs 100', false, 10],
        ['Exactly 90', true, 0],
      ]);

      const broke = await member('Broke', { pointsAvailable: 0 });
      const [first] = (await find(broke, { wantCategoryId: LANGUAGES })).data;
      expect(first).toMatchObject({ canAfford: false, pointsNeeded: 100 });
    });
  });

  // --- order and pages -----------------------------------------------------------

  describe('order (step 8) and pagination', () => {
    it('groups: mutual + keyword, keyword, mutual, the rest; inside each: balanced first, then newest', async () => {
      await service(samer, { category: DESIGN, price: 100 });
      const mutualA = await member('Mutual A');
      const mutualB = await member('Mutual B');
      await booked(mutualA, DESIGN);
      await booked(mutualB, DESIGN);
      const plainA = await member('Plain A');
      const plainB = await member('Plain B');

      // ages: bigger = older. Balanced = price 100 (vs my 100), unbalanced = 300.
      await service(plainA, { title: 'rest, newest', ageMinutes: 1 });
      await service(mutualA, {
        title: 'mutual, unbalanced, newest',
        price: 300,
        ageMinutes: 2,
      });
      await service(plainB, {
        title: 'keyword only, newest IELTS',
        ageMinutes: 3,
      });
      await service(mutualB, {
        title: 'mutual + keyword, unbalanced IELTS',
        price: 300,
        ageMinutes: 4,
      });
      await service(mutualA, {
        title: 'mutual, balanced, oldest',
        price: 100,
        ageMinutes: 5,
      });
      await service(plainA, {
        title: 'keyword only, older IELTS',
        ageMinutes: 6,
      });
      await service(mutualB, {
        title: 'mutual + keyword, balanced IELTS',
        price: 100,
        ageMinutes: 7,
      });
      await service(plainB, { title: 'rest, oldest', ageMinutes: 8 });

      expect(
        await byTitle(samer, { wantCategoryId: LANGUAGES, keyword: 'ielts' }),
      ).toEqual([
        'mutual + keyword, balanced IELTS',
        'mutual + keyword, unbalanced IELTS',
        'keyword only, newest IELTS',
        'keyword only, older IELTS',
        'mutual, balanced, oldest',
        'mutual, unbalanced, newest',
        'rest, newest',
        'rest, oldest',
      ]);
    });

    it('pages are stable: no repeats, no gaps, the right total', async () => {
      const reem = await member('Reem');
      for (let i = 0; i < 5; i += 1) {
        await service(reem, { title: `Lesson ${i}` });
      }
      // Same created_at for all: only the id tie-break keeps the order stable.
      await dataSource.query(
        `UPDATE "services" SET "created_at" = now() WHERE "provider_id" = $1`,
        [reem.id],
      );

      const all = await byTitle(samer, { wantCategoryId: LANGUAGES });
      const pages = [];
      for (const page of [1, 2, 3]) {
        const result = await find(samer, {
          wantCategoryId: LANGUAGES,
          page,
          pageSize: 2,
        });
        expect(result.meta).toEqual({ page, pageSize: 2, total: 5 });
        pages.push(...result.data.map((m) => m.service.title));
      }
      expect(pages).toEqual(all);
      expect(new Set(pages).size).toBe(5);

      const beyond = await find(samer, {
        wantCategoryId: LANGUAGES,
        page: 9,
        pageSize: 2,
      });
      expect(beyond).toEqual({
        data: [],
        meta: { page: 9, pageSize: 2, total: 5 },
      });
    });
  });
});
