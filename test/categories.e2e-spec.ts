import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  DataSource,
  QueryFailedError,
  UpdateValuesMissingError,
} from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { CATEGORY_ICONS } from '../src/categories/categories.constants.js';
import { Category } from '../src/categories/category.entity.js';
import { MailTransport } from '../src/mail/mail.transport.js';
import { Service } from '../src/services/service.entity.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';
import { insertUser, resetDatabase } from './helpers/test-db.js';

const ID = (n: number) =>
  `5e0c7a10-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;

/** SRS 6.4 (v1.4.2), in display order: [id, nameEn, nameAr, slug, icon]. */
const EXPECTED = [
  [ID(3), 'Design', 'التصميم', 'design', 'design'],
  [ID(2), 'Programming', 'البرمجة', 'programming', 'programming'],
  [ID(1), 'Languages', 'اللغات', 'languages', 'languages'],
  [ID(5), 'Music', 'الموسيقى', 'music', 'music'],
  [ID(6), 'Cooking', 'الطبخ', 'cooking', 'cooking'],
  [ID(4), 'Business', 'الأعمال', 'business', 'business'],
  [
    ID(9),
    'Digital Marketing',
    'التسويق الرقمي',
    'digital-marketing',
    'digital-marketing',
  ],
  [ID(7), 'Voice-over', 'التعليق الصوتي', 'voice-over', 'voice-over'],
  [ID(8), 'AI Services', 'ذكاء اصطناعي', 'ai-services', 'ai-services'],
  [ID(10), 'Other Skills & Services', 'مهارات وخدمات أخرى', 'other', 'general'],
] as const;

/** A full category row for raw inserts; tests override one field. */
const row = (overrides: Record<string, unknown> = {}) => ({
  name_en: 'Test Category',
  name_ar: 'تصنيف تجريبي',
  slug: 'test-category',
  icon: 'general',
  base_rate: 80,
  base_points: 120,
  min_points: 60,
  max_points: 500,
  sort_order: 99,
  ...overrides,
});

describe('Categories (v1.4.2: slug, icon keys, design list)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const http = () => request(app.getHttpServer());

  /** Inserts a raw category row; returns the error PostgreSQL raised, if any. */
  const insert = async (values: Record<string, unknown>) => {
    const columns = Object.keys(values);
    try {
      await dataSource.query(
        `INSERT INTO "categories" (${columns.map((c) => `"${c}"`).join(', ')})
         VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')})`,
        Object.values(values),
      );
      return null;
    } catch (error) {
      if (!(error instanceof QueryFailedError)) throw error;
      return error.driverError as { code: string; constraint?: string };
    }
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailTransport)
      .useValue(new MemoryMailTransport())
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(dataSource);
  });

  afterEach(async () => {
    // Categories survive the reset: drop any row a test added.
    await dataSource.query(
      `DELETE FROM "categories" WHERE "id"::text NOT LIKE '5e0c7a10-%'`,
    );
  });

  describe('GET /categories', () => {
    it('public: the 10 design categories in order, Other last, exactly the contract fields', async () => {
      const res = await http().get('/api/v1/categories').expect(200);

      expect(
        res.body.data.map(
          (c: Record<string, unknown>) =>
            [c.id, c.nameEn, c.nameAr, c.slug, c.icon] as const,
        ),
      ).toEqual(EXPECTED);
      expect(
        res.body.data.map((c: { sortOrder: number }) => c.sortOrder),
      ).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect(res.body.data.at(-1)).toMatchObject({
        isOther: true,
        slug: 'other',
        icon: 'general',
      });
      expect(
        res.body.data.filter((c: { isOther: boolean }) => c.isOther),
      ).toHaveLength(1);
      for (const category of res.body.data) {
        expect(Object.keys(category).sort()).toEqual(
          [
            'icon',
            'id',
            'isOther',
            'nameAr',
            'nameEn',
            'slug',
            'sortOrder',
          ].sort(),
        );
        expect(CATEGORY_ICONS).toContain(category.icon);
      }
    });

    it('hides an inactive category', async () => {
      const repo = dataSource.getRepository(Category);
      await repo.update({ id: ID(5) }, { isActive: false });
      try {
        const res = await http().get('/api/v1/categories').expect(200);
        expect(
          res.body.data.map((c: { slug: string }) => c.slug),
        ).not.toContain('music');
        expect(res.body.data).toHaveLength(9);
      } finally {
        await repo.update({ id: ID(5) }, { isActive: true });
      }
    });

    it('service cards carry the category slug and icon', async () => {
      const provider = await insertUser(dataSource, { fullName: 'Reem' });
      const repo = dataSource.getRepository(Service);
      const service = await repo.save(
        repo.create({
          providerId: provider.id,
          categoryId: ID(9),
          title: 'Social media plan',
          description: 'A service used by the categories tests, long enough.',
          type: 'DELIVERABLE',
          deliveryDays: 5,
          complexity: 'SIMPLE',
          pricePoints: 120,
          suggestedPoints: 120,
        }),
      );

      const res = await http()
        .get(`/api/v1/services/${service.id}`)
        .expect(200);
      expect(res.body.category).toEqual({
        id: ID(9),
        nameEn: 'Digital Marketing',
        nameAr: 'التسويق الرقمي',
        slug: 'digital-marketing',
        icon: 'digital-marketing',
        isOther: false,
        sortOrder: 7,
      });
      expect(res.body.provider).toHaveProperty('hasVerifiedBadge', false);
      expect(res.body).toHaveProperty('customCategoryName', null);
    });
  });

  describe('the migration (renamed in place, pricing unchanged)', () => {
    it('kept every seeded id and the 80 / 120 / 60 / 500 pricing', async () => {
      const rows = (await dataSource.query(
        `SELECT "id", "base_rate", "base_points", "min_points", "max_points"
           FROM "categories" WHERE "id"::text LIKE '5e0c7a10-%' ORDER BY "id"`,
      )) as Array<Record<string, unknown>>;

      expect(rows.map((r) => r.id)).toEqual(
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(ID),
      );
      for (const r of rows) {
        expect(r).toMatchObject({
          base_rate: 80,
          base_points: 120,
          min_points: 60,
          max_points: 500,
        });
      }
    });
  });

  describe('database rules (SRS 6.2)', () => {
    it('refuses an icon outside the 10 keys, an image URL and a null icon', async () => {
      for (const icon of ['rocket', 'https://cdn.example.com/icon.png']) {
        expect(await insert(row({ icon }))).toMatchObject({
          code: '23514',
          constraint: 'chk_categories_icon',
        });
      }
      expect(await insert(row({ icon: null }))).toMatchObject({
        code: '23502', // not null
      });
    });

    it('defaults the icon to general when none is given', async () => {
      const { icon: _icon, ...withoutIcon } = row();
      expect(await insert(withoutIcon)).toBeNull();
      const [saved] = (await dataSource.query(
        `SELECT "icon" FROM "categories" WHERE "slug" = 'test-category'`,
      )) as Array<{ icon: string }>;
      expect(saved.icon).toBe('general');
    });

    it('refuses a badly formed, missing or duplicate slug', async () => {
      for (const slug of ['Design', 'voice over', 'voice--over', '-x', 'x-']) {
        expect(await insert(row({ slug }))).toMatchObject({
          code: '23514',
          constraint: 'chk_categories_slug',
        });
      }
      const { slug: _slug, ...withoutSlug } = row();
      expect(await insert(withoutSlug)).toMatchObject({ code: '23502' });
      expect(await insert(row({ slug: 'design' }))).toMatchObject({
        code: '23505',
        constraint: 'uq_categories_slug',
      });
    });

    it('never changes the slug through the entity (update: false)', async () => {
      const repo = dataSource.getRepository(Category);
      const design = await repo.findOneByOrFail({ id: ID(3) });

      // save(): the slug change is left out of the UPDATE.
      design.slug = 'something-else';
      await repo.save(design);
      // update() with only the slug: nothing is left to write.
      await expect(
        repo.update({ id: ID(3) }, { slug: 'another-one' }),
      ).rejects.toThrow(UpdateValuesMissingError);
      // update() with the slug next to a real field: only the field is written.
      await repo.update({ id: ID(3) }, { slug: 'third-try', sortOrder: 1 });

      expect((await repo.findOneByOrFail({ id: ID(3) })).slug).toBe('design');
    });
  });
});
