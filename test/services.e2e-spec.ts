import { Test, type TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { notificationRecipients } from './helpers/notifications.js';
import { CategorySuggestion } from '../src/categories/category-suggestion.entity.js';
import { AppException } from '../src/common/app.exception.js';
import { MailTransport } from '../src/mail/mail.transport.js';
import { Service } from '../src/services/service.entity.js';
import type { CreateServiceInput } from '../src/services/services.schemas.js';
import { ServicesModule } from '../src/services/services.module.js';
import { ServicesSearchService } from '../src/services/services-search.service.js';
import { ServicesService } from '../src/services/services.service.js';
import type { User } from '../src/users/user.entity.js';
import { GiftsService } from '../src/wallet/gifts.service.js';
import { WalletTransaction } from '../src/wallet/wallet-transaction.entity.js';
import {
  insertUser,
  reloadUser,
  resetDatabase,
  testDatabaseModule,
} from './helpers/test-db.js';
import {
  mailConfigModule,
  MemoryMailTransport,
} from './helpers/memory-mail.js';

/** Seeded categories (SRS 6.4): all 80 / 120 / 60 / 500. */
const LANGUAGES = '5e0c7a10-0000-4000-8000-000000000001';
const DESIGN = '5e0c7a10-0000-4000-8000-000000000003';
const OTHER = '5e0c7a10-0000-4000-8000-000000000010';

/** English, 60 min, Intermediate: suggested 100, allowed 80-120 (SRS 3.4). */
const session = (overrides: Partial<CreateServiceInput> = {}) =>
  ({
    categoryId: LANGUAGES,
    title: 'IELTS speaking practice',
    description: 'One hour of real IELTS speaking questions with feedback.',
    type: 'SESSION',
    durationMinutes: 60,
    level: 'INTERMEDIATE',
    mode: 'ONLINE',
    pricePoints: 100,
    ...overrides,
  }) as CreateServiceInput;

/** Logo, Medium: suggested 155, allowed 124-186 (SRS 3.4). */
const deliverable = (overrides: Partial<CreateServiceInput> = {}) =>
  ({
    categoryId: DESIGN,
    title: 'Logo design, medium',
    description: 'A logo with two concepts and one round of changes.',
    type: 'DELIVERABLE',
    deliveryDays: 5,
    complexity: 'MEDIUM',
    pricePoints: 155,
    ...overrides,
  }) as CreateServiceInput;

/** Runs `fn` and returns the AppException's status and body (fails if it doesn't throw one). */
async function appError(
  fn: () => Promise<unknown>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const error = await fn().then(
    () => {
      throw new Error('expected an AppException');
    },
    (e: unknown) => e,
  );
  if (!(error instanceof AppException)) throw error;
  return {
    status: error.getStatus(),
    body: error.getResponse() as Record<string, unknown>,
  };
}

describe('Services (real database)', () => {
  let moduleRef: TestingModule;
  let dataSource: DataSource;
  let services: ServicesService;
  let search: ServicesSearchService;
  let member: User;
  const mail = new MemoryMailTransport();

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [mailConfigModule(), testDatabaseModule(), ServicesModule],
    })
      .overrideProvider(MailTransport)
      .useValue(mail)
      .compile();
    dataSource = moduleRef.get(DataSource);
    services = moduleRef.get(ServicesService);
    search = moduleRef.get(ServicesSearchService);
  });

  afterAll(() => moduleRef.close());

  beforeEach(async () => {
    await resetDatabase(dataSource);
    mail.clear();
    member = await insertUser(dataSource, { fullName: 'Reem Khalil' });
  });

  const transactions = (userId: string) =>
    dataSource.getRepository(WalletTransaction).findBy({ userId });
  const serviceRows = (providerId: string) =>
    dataSource.getRepository(Service).findBy({ providerId });
  const suggestionRows = () =>
    dataSource.getRepository(CategorySuggestion).find();
  const setSetting = (key: string, value: unknown) =>
    dataSource.query(
      `UPDATE "settings" SET "value" = $2::jsonb WHERE "key" = $1`,
      [key, JSON.stringify(value)],
    );
  /** Inserts `count` ACTIVE services for the member directly (faster than the API). */
  const fillActive = async (providerId: string, count: number) => {
    for (let i = 0; i < count; i += 1) {
      await dataSource.getRepository(Service).insert({
        providerId,
        categoryId: LANGUAGES,
        title: `Filler service ${i}`,
        description: 'A filler service used to reach the limit in tests.',
        type: 'SESSION',
        durationMinutes: 60,
        level: 'BEGINNER',
        mode: 'ONLINE',
        pricePoints: 80,
        suggestedPoints: 80,
      });
    }
  };

  describe('create (SRS 7.1, 7.4)', () => {
    it('saves an ACTIVE session with the suggested price and the response shape of OpenAPI Service', async () => {
      const created = await services.create(
        member.id,
        session({ pricePoints: 110 }),
      );

      expect(created).toMatchObject({
        title: 'IELTS speaking practice',
        type: 'SESSION',
        status: 'ACTIVE',
        durationMinutes: 60,
        level: 'INTERMEDIATE',
        mode: 'ONLINE',
        deliveryDays: null,
        complexity: null,
        customCategoryName: null,
        pricePoints: 110,
        suggestedPoints: 100,
        ratingAvg: 0,
        ratingCount: 0,
        completedCount: 0,
        category: { id: LANGUAGES, nameEn: 'Languages', isOther: false },
        provider: {
          id: member.id,
          fullName: 'Reem Khalil',
          ratingAvg: 0,
          ratingCount: 0,
          hasVerifiedBadge: false,
        },
      });
      // the provider card never carries contact details
      expect(created.provider).not.toHaveProperty('email');
      expect(created.provider).not.toHaveProperty('phone');
    });

    it('saves a deliverable with only the deliverable fields', async () => {
      const created = await services.create(member.id, deliverable());

      expect(created).toMatchObject({
        type: 'DELIVERABLE',
        deliveryDays: 5,
        complexity: 'MEDIUM',
        durationMinutes: null,
        level: null,
        mode: null,
        suggestedPoints: 155,
      });
    });

    it('refuses a price outside the allowed range (SRV-R2)', async () => {
      const error = await appError(() =>
        services.create(member.id, session({ pricePoints: 121 })),
      );

      expect(error).toMatchObject({
        status: 422,
        body: {
          code: 'PRICE_OUT_OF_RANGE',
          details: [
            { field: 'pricePoints', message: 'Must be between 80 and 120' },
          ],
        },
      });
      expect(await serviceRows(member.id)).toEqual([]);
    });

    it('refuses a session length that is not in the setting (60 / 120)', async () => {
      const error = await appError(() =>
        services.create(member.id, session({ durationMinutes: 90 })),
      );

      expect(error).toMatchObject({
        status: 400,
        body: {
          code: 'VALIDATION_ERROR',
          details: [{ field: 'durationMinutes' }],
        },
      });
    });

    it('refuses an inactive or unknown category', async () => {
      await dataSource.query(
        `UPDATE "categories" SET "is_active" = false WHERE "id" = $1`,
        [DESIGN],
      );
      try {
        const error = await appError(() =>
          services.create(member.id, deliverable()),
        );
        expect(error).toMatchObject({
          status: 400,
          body: {
            code: 'VALIDATION_ERROR',
            details: [{ field: 'categoryId' }],
          },
        });
      } finally {
        await dataSource.query(
          `UPDATE "categories" SET "is_active" = true WHERE "id" = $1`,
          [DESIGN],
        );
      }
    });

    it('re-checks the verified member on the locked row (SRV-R3)', async () => {
      const noPhone = await insertUser(dataSource, { phone: null });

      expect(
        await appError(() => services.create(noPhone.id, session())),
      ).toMatchObject({
        status: 403,
        body: { code: 'PHONE_REQUIRED' },
      });
    });
  });

  describe('first published service gift (SRV-12, 3.8)', () => {
    it('gives 80 points with the first service, in the same transaction, then emails after commit', async () => {
      const created = await services.create(member.id, session());

      expect(created.giftPoints).toBe(80);
      expect((await reloadUser(dataSource, member.id)).pointsAvailable).toBe(
        80,
      );
      expect(await transactions(member.id)).toMatchObject([
        { type: 'FIRST_SERVICE_BONUS', availableChange: 80 },
      ]);
      await vi.waitFor(() => expect(mail.to(member.email)).toHaveLength(1));
      expect(mail.to(member.email)[0].subject).toMatch(/80/);
      expect(await notificationRecipients(dataSource, 'FIRST_SERVICE_POINTS', { serviceId: created.id, points: 80 })).toEqual([member.email]);
    });

    it('gives nothing with the second service (giftPoints 0, no email)', async () => {
      await services.create(member.id, session());
      await vi.waitFor(() => expect(mail.to(member.email)).toHaveLength(1));

      const second = await services.create(member.id, deliverable());

      expect(second.giftPoints).toBe(0);
      expect(await notificationRecipients(dataSource, 'FIRST_SERVICE_POINTS', { serviceId: second.id })).toEqual([]);
      expect((await reloadUser(dataSource, member.id)).pointsAvailable).toBe(
        80,
      );
      expect(await transactions(member.id)).toHaveLength(1);
      expect(mail.to(member.email)).toHaveLength(1);
    });

    it('gives nothing again after archiving the first service and creating a new one', async () => {
      const first = await services.create(member.id, session());
      await services.changeStatus(member.id, first.id, 'ARCHIVED');

      expect((await services.create(member.id, session())).giftPoints).toBe(0);
      expect(await transactions(member.id)).toHaveLength(1);
    });

    it('is rolled back with the service when the transaction fails after the gift', async () => {
      // Let the real gift run, then fail inside the same transaction.
      const gifts = moduleRef.get(GiftsService);
      const original = gifts.grantFirstServiceIfEligible.bind(gifts);
      const spy = vi
        .spyOn(gifts, 'grantFirstServiceIfEligible')
        .mockImplementation(async (manager, userId) => {
          await original(manager, userId);
          throw new Error('failure after the gift');
        });
      try {
        await expect(services.create(member.id, session())).rejects.toThrow(
          'failure after the gift',
        );
      } finally {
        spy.mockRestore();
      }

      expect(await serviceRows(member.id)).toEqual([]);
      expect(await transactions(member.id)).toEqual([]);
      expect((await reloadUser(dataSource, member.id)).pointsAvailable).toBe(0);
      expect(mail.sent).toEqual([]);
    });

    it('gives exactly one gift when the first services are created at once', async () => {
      const results = await Promise.all(
        Array.from({ length: 5 }, () => services.create(member.id, session())),
      );

      expect(results.map((r) => r.giftPoints).sort((a, b) => a - b)).toEqual([
        0, 0, 0, 0, 80,
      ]);
      expect(await transactions(member.id)).toHaveLength(1);
      expect((await reloadUser(dataSource, member.id)).pointsAvailable).toBe(
        80,
      );
    });
  });

  describe('active services limit (SRV-10, SRV-R4)', () => {
    it('reads the limit from the setting limits.max_active_services', async () => {
      await setSetting('limits.max_active_services', 2);
      try {
        await fillActive(member.id, 2);
        expect(
          await appError(() => services.create(member.id, session())),
        ).toMatchObject({
          status: 422,
          body: { code: 'LIMIT_REACHED' },
        });
      } finally {
        await setSetting('limits.max_active_services', 10);
      }
    });

    it('lets exactly one of 11 concurrent creates take the 10th place', async () => {
      await fillActive(member.id, 9);

      const outcomes = await Promise.allSettled(
        Array.from({ length: 11 }, () => services.create(member.id, session())),
      );

      const created = outcomes.filter((o) => o.status === 'fulfilled');
      const refused = outcomes.filter(
        (o): o is PromiseRejectedResult => o.status === 'rejected',
      );
      expect(created).toHaveLength(1);
      expect(refused).toHaveLength(10);
      for (const r of refused) {
        expect((r.reason as AppException).getResponse()).toMatchObject({
          code: 'LIMIT_REACHED',
        });
      }
      const active = (await serviceRows(member.id)).filter(
        (s) => s.status === 'ACTIVE',
      );
      expect(active).toHaveLength(10);
    });

    it('paused and archived services do not count', async () => {
      await fillActive(member.id, 10);
      await dataSource.query(
        `UPDATE "services" SET "status" = 'PAUSED' WHERE "id" = (SELECT "id" FROM "services" WHERE "provider_id" = $1 LIMIT 1)`,
        [member.id],
      );

      await expect(
        services.create(member.id, session()),
      ).resolves.toMatchObject({
        status: 'ACTIVE',
      });
    });

    it('refuses re-activating a paused service as the 11th, and lets only one of two concurrent re-activations through', async () => {
      const a = await services.create(member.id, session());
      const b = await services.create(member.id, session());
      await services.changeStatus(member.id, a.id, 'PAUSED');
      await services.changeStatus(member.id, b.id, 'PAUSED');
      await fillActive(member.id, 9);

      const outcomes = await Promise.allSettled([
        services.changeStatus(member.id, a.id, 'ACTIVE'),
        services.changeStatus(member.id, b.id, 'ACTIVE'),
      ]);

      expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
      const refused = outcomes.find(
        (o): o is PromiseRejectedResult => o.status === 'rejected',
      )!;
      expect((refused.reason as AppException).getResponse()).toMatchObject({
        code: 'LIMIT_REACHED',
      });
    });
  });

  describe('"Other" category and suggestions (CAT-04)', () => {
    const otherSession = (name?: string) =>
      session({ categoryId: OTHER, customCategoryName: name });

    it('creates a suggestion, then counts the same name from another service', async () => {
      const first = await services.create(
        member.id,
        otherSession('  Arabic   Calligraphy '),
      );
      await services.create(member.id, otherSession('arabic calligraphy'));

      expect(first.customCategoryName).toBe('Arabic Calligraphy');
      expect(await suggestionRows()).toMatchObject([
        {
          name: 'Arabic Calligraphy',
          normalizedName: 'arabic calligraphy',
          requestCount: 2,
        },
      ]);
    });

    it('requires the custom name for "Other" and refuses it elsewhere', async () => {
      expect(
        await appError(() => services.create(member.id, otherSession())),
      ).toMatchObject({
        status: 400,
        body: { details: [{ field: 'customCategoryName' }] },
      });
      expect(
        await appError(() =>
          services.create(
            member.id,
            session({ customCategoryName: 'Calligraphy' }),
          ),
        ),
      ).toMatchObject({
        status: 400,
        body: { details: [{ field: 'customCategoryName' }] },
      });
      expect(await suggestionRows()).toEqual([]);
    });

    it('does not count the suggestion when the create fails', async () => {
      await fillActive(member.id, 10);

      await appError(() => services.create(member.id, otherSession('Pottery')));

      expect(await suggestionRows()).toEqual([]);
    });

    it('on edit: a new name counts, the same name does not, and leaving "Other" clears it', async () => {
      const created = await services.create(member.id, otherSession('Pottery'));

      await services.update(member.id, created.id, {
        customCategoryName: 'POTTERY ',
      });
      expect(await suggestionRows()).toMatchObject([
        { normalizedName: 'pottery', requestCount: 1 },
      ]);

      await services.update(member.id, created.id, {
        customCategoryName: 'Origami',
      });
      const names = (await suggestionRows()).map((s) => [
        s.normalizedName,
        s.requestCount,
      ]);
      expect(
        names.sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      ).toEqual([
        ['origami', 1],
        ['pottery', 1],
      ]);

      const moved = await services.update(member.id, created.id, {
        categoryId: LANGUAGES,
      });
      expect(moved).toMatchObject({
        category: { id: LANGUAGES },
        customCategoryName: null,
      });
      expect(
        (
          await dataSource
            .getRepository(Service)
            .findOneByOrFail({ id: created.id })
        ).suggestionId,
      ).toBeNull();
    });

    it('on edit: moving into "Other" needs a name', async () => {
      const created = await services.create(member.id, session());

      expect(
        await appError(() =>
          services.update(member.id, created.id, { categoryId: OTHER }),
        ),
      ).toMatchObject({
        status: 400,
        body: { details: [{ field: 'customCategoryName' }] },
      });

      await expect(
        services.update(member.id, created.id, {
          categoryId: OTHER,
          customCategoryName: 'Pottery',
        }),
      ).resolves.toMatchObject({
        category: { isOther: true },
        customCategoryName: 'Pottery',
      });
    });
  });

  describe('edit (SRV-04, SRV-05, SRV-R1, SRV-R5)', () => {
    it('changes texts without touching the price', async () => {
      const created = await services.create(member.id, session());

      const updated = await services.update(member.id, created.id, {
        title: 'IELTS speaking (band 7+)',
        mode: 'BOTH',
      });

      expect(updated).toMatchObject({
        title: 'IELTS speaking (band 7+)',
        mode: 'BOTH',
        pricePoints: 100,
        suggestedPoints: 100,
      });
    });

    it('re-checks the price when a pricing field changes, and saves the new suggestion', async () => {
      const created = await services.create(member.id, session()); // 100, allowed 80-120

      // 120 minutes, Intermediate: suggested 200, allowed 160-240. The old price 100 no longer fits.
      expect(
        await appError(() =>
          services.update(member.id, created.id, { durationMinutes: 120 }),
        ),
      ).toMatchObject({ status: 422, body: { code: 'PRICE_OUT_OF_RANGE' } });

      const updated = await services.update(member.id, created.id, {
        durationMinutes: 120,
        pricePoints: 210,
      });
      expect(updated).toMatchObject({
        durationMinutes: 120,
        pricePoints: 210,
        suggestedPoints: 200,
      });
    });

    it('re-checks with the stored category factors when only the level changes', async () => {
      const created = await services.create(
        member.id,
        session({ pricePoints: 120 }),
      );

      // Beginner: suggested 80, allowed 64-96, so 120 is now too high
      expect(
        await appError(() =>
          services.update(member.id, created.id, { level: 'BEGINNER' }),
        ),
      ).toMatchObject({ status: 422, body: { code: 'PRICE_OUT_OF_RANGE' } });
    });

    it('refuses fields of the other type', async () => {
      const created = await services.create(member.id, session());

      expect(
        await appError(() =>
          services.update(member.id, created.id, { complexity: 'SIMPLE' }),
        ),
      ).toMatchObject({
        status: 400,
        body: {
          details: [
            {
              field: 'complexity',
              message: 'Must be empty for a SESSION service',
            },
          ],
        },
      });
    });

    it('keeps a category the admin deactivated later, priced with its factors', async () => {
      const created = await services.create(member.id, deliverable());
      await dataSource.query(
        `UPDATE "categories" SET "is_active" = false WHERE "id" = $1`,
        [DESIGN],
      );
      try {
        await expect(
          services.update(member.id, created.id, { pricePoints: 160 }),
        ).resolves.toMatchObject({
          pricePoints: 160,
          category: { id: DESIGN },
        });
      } finally {
        await dataSource.query(
          `UPDATE "categories" SET "is_active" = true WHERE "id" = $1`,
          [DESIGN],
        );
      }
    });

    it('is for the owner only, and 404 for an unknown id', async () => {
      const created = await services.create(member.id, session());
      const stranger = await insertUser(dataSource);

      expect(
        await appError(() =>
          services.update(stranger.id, created.id, {
            title: 'Taken over title',
          }),
        ),
      ).toMatchObject({ status: 403, body: { code: 'FORBIDDEN' } });
      expect(
        await appError(() =>
          services.update(member.id, '00000000-0000-4000-8000-000000000000', {
            title: 'Nothing here',
          }),
        ),
      ).toMatchObject({ status: 404, body: { code: 'NOT_FOUND' } });
    });

    it('refuses editing an archived service (SRV-R5)', async () => {
      const created = await services.create(member.id, session());
      await services.changeStatus(member.id, created.id, 'ARCHIVED');

      expect(
        await appError(() =>
          services.update(member.id, created.id, {
            title: 'Back from the dead',
          }),
        ),
      ).toMatchObject({
        status: 409,
        body: { code: 'INVALID_STATE_TRANSITION' },
      });
    });
  });

  describe('status (SRS 7.3, SRV-06)', () => {
    it('follows ACTIVE -> PAUSED -> ACTIVE -> ARCHIVED and records who archived', async () => {
      const created = await services.create(member.id, session());

      expect(
        await services.changeStatus(member.id, created.id, 'PAUSED'),
      ).toMatchObject({ status: 'PAUSED' });
      expect(
        await services.changeStatus(member.id, created.id, 'ACTIVE'),
      ).toMatchObject({ status: 'ACTIVE' });
      expect(
        await services.changeStatus(member.id, created.id, 'ARCHIVED'),
      ).toMatchObject({ status: 'ARCHIVED' });
      expect(
        (
          await dataSource
            .getRepository(Service)
            .findOneByOrFail({ id: created.id })
        ).archivedBy,
      ).toBe(member.id);
    });

    it('refuses the same status again and anything after ARCHIVED', async () => {
      const created = await services.create(member.id, session());

      expect(
        await appError(() =>
          services.changeStatus(member.id, created.id, 'ACTIVE'),
        ),
      ).toMatchObject({
        status: 409,
        body: { code: 'INVALID_STATE_TRANSITION' },
      });

      await services.changeStatus(member.id, created.id, 'ARCHIVED');
      for (const status of ['ACTIVE', 'PAUSED', 'ARCHIVED'] as const) {
        expect(
          await appError(() =>
            services.changeStatus(member.id, created.id, status),
          ),
        ).toMatchObject({
          status: 409,
          body: { code: 'INVALID_STATE_TRANSITION' },
        });
      }
    });

    it('is for the owner only', async () => {
      const created = await services.create(member.id, session());
      const stranger = await insertUser(dataSource);

      expect(
        await appError(() =>
          services.changeStatus(stranger.id, created.id, 'PAUSED'),
        ),
      ).toMatchObject({ status: 403, body: { code: 'FORBIDDEN' } });
    });
  });

  describe('details and my services', () => {
    it('shows paused and archived services, but hides a suspended provider (SRV-07, SRV-11)', async () => {
      const created = await services.create(member.id, session());
      await services.changeStatus(member.id, created.id, 'ARCHIVED');

      expect(await services.getPublic(created.id)).toMatchObject({
        status: 'ARCHIVED',
      });

      await dataSource.query(
        `UPDATE "users" SET "status" = 'SUSPENDED' WHERE "id" = $1`,
        [member.id],
      );
      expect(
        await appError(() => services.getPublic(created.id)),
      ).toMatchObject({ status: 404 });
      expect(
        await appError(() => services.getPublic('not-a-uuid')),
      ).toMatchObject({ status: 404 });
    });

    it('lists my services in every status, newest first, with a status filter and pages', async () => {
      const a = await services.create(
        member.id,
        session({ title: 'First service title' }),
      );
      const b = await services.create(
        member.id,
        deliverable({ title: 'Second service title' }),
      );
      await services.changeStatus(member.id, a.id, 'PAUSED');
      const someoneElse = await insertUser(dataSource);
      await services.create(someoneElse.id, session());

      const all = await services.listMine(member.id, { page: 1, pageSize: 20 });
      expect(all.meta).toEqual({ page: 1, pageSize: 20, total: 2 });
      expect(all.data.map((s) => s.id)).toEqual([b.id, a.id]);

      const paused = await services.listMine(member.id, {
        page: 1,
        pageSize: 20,
        status: 'PAUSED',
      });
      expect(paused.data.map((s) => s.id)).toEqual([a.id]);

      const page2 = await services.listMine(member.id, {
        page: 2,
        pageSize: 1,
      });
      expect(page2).toMatchObject({ data: [{ id: a.id }], meta: { total: 2 } });
    });
  });

  describe('search (SRS 8.2)', () => {
    const query = (extra: Record<string, unknown> = {}) =>
      search.search({
        page: 1,
        pageSize: 20,
        sort: 'rating',
        ...extra,
      } as never);
    const ids = async (extra: Record<string, unknown> = {}) =>
      (await query(extra)).data.map((s) => s.title);

    beforeEach(async () => {
      const other = await insertUser(dataSource, { fullName: 'Omar' });
      await services.create(
        member.id,
        session({ title: 'IELTS speaking practice', pricePoints: 100 }),
      );
      await services.create(
        member.id,
        deliverable({ title: 'Logo design, medium', pricePoints: 160 }),
      );
      await services.create(
        other.id,
        session({
          title: 'Programming tutoring',
          description:
            'Learn TypeScript with 100% real projects and_underscores.',
          level: 'EXPERT',
          mode: 'IN_PERSON',
          pricePoints: 140,
        }),
      );
    });

    it('returns only active services as ServiceCards with page meta', async () => {
      const result = await query();

      expect(result.meta).toEqual({ page: 1, pageSize: 20, total: 3 });
      expect(result.data[0]).toHaveProperty('provider.hasVerifiedBadge');
      expect(result.data[0]).not.toHaveProperty('description');
      expect(result.data[0]).not.toHaveProperty('status');
    });

    it('hides paused, archived, suspended providers and inactive categories', async () => {
      const [logo] = (await serviceRows(member.id)).filter(
        (s) => s.type === 'DELIVERABLE',
      );
      await services.changeStatus(member.id, logo.id, 'PAUSED');
      expect(await ids()).not.toContain('Logo design, medium');

      await dataSource.query(
        `UPDATE "categories" SET "is_active" = false WHERE "id" = $1`,
        [LANGUAGES],
      );
      try {
        expect(await ids()).toEqual([]);
      } finally {
        await dataSource.query(
          `UPDATE "categories" SET "is_active" = true WHERE "id" = $1`,
          [LANGUAGES],
        );
      }

      await dataSource.query(
        `UPDATE "users" SET "status" = 'SUSPENDED' WHERE "id" = $1`,
        [member.id],
      );
      expect(await ids()).toEqual(['Programming tutoring']);
    });

    it('filters by text (case-insensitive, wildcards taken literally)', async () => {
      expect(await ids({ q: 'ielts' })).toEqual(['IELTS speaking practice']);
      expect(await ids({ q: 'typescript' })).toEqual(['Programming tutoring']); // description
      expect(await ids({ q: '100%' })).toEqual(['Programming tutoring']);
      expect(await ids({ q: '%' })).toEqual(['Programming tutoring']);
      expect(await ids({ q: 'and_u' })).toEqual(['Programming tutoring']);
      expect(await ids({ q: 'd_s' })).toEqual([]); // "_" is not "any character"
    });

    it('filters by category, type, level, complexity, mode and price range', async () => {
      expect(await ids({ categoryId: DESIGN })).toEqual([
        'Logo design, medium',
      ]);
      expect((await ids({ type: 'SESSION' })).sort()).toEqual([
        'IELTS speaking practice',
        'Programming tutoring',
      ]);
      expect(await ids({ level: 'EXPERT' })).toEqual(['Programming tutoring']);
      expect(await ids({ complexity: 'MEDIUM' })).toEqual([
        'Logo design, medium',
      ]);
      expect(await ids({ mode: 'IN_PERSON' })).toEqual([
        'Programming tutoring',
      ]);
      expect(await ids({ minPrice: 120, maxPrice: 155 })).toEqual([
        'Programming tutoring',
      ]);
    });

    it('sorts by rating, newest and price', async () => {
      await dataSource.query(
        `UPDATE "services" SET "rating_avg" = 4.5, "rating_count" = 3 WHERE "title" = 'Logo design, medium'`,
      );

      expect((await ids())[0]).toBe('Logo design, medium');
      expect(await ids({ sort: 'newest' })).toEqual([
        'Programming tutoring',
        'Logo design, medium',
        'IELTS speaking practice',
      ]);
      expect(await ids({ sort: 'price_asc' })).toEqual([
        'IELTS speaking practice',
        'Programming tutoring',
        'Logo design, medium',
      ]);
      expect(await ids({ sort: 'price_desc' })).toEqual([
        'Logo design, medium',
        'Programming tutoring',
        'IELTS speaking practice',
      ]);
    });

    it('pages through the results', async () => {
      const page2 = await query({ sort: 'price_asc', page: 2, pageSize: 2 });

      expect(page2.meta).toEqual({ page: 2, pageSize: 2, total: 3 });
      expect(page2.data.map((s) => s.title)).toEqual(['Logo design, medium']);
    });
  });
});
