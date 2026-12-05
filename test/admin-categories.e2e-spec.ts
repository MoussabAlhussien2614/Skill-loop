import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { notificationRecipients } from './helpers/notifications.js';
import { Category } from '../src/categories/category.entity.js';
import type { User } from '../src/users/user.entity.js';
import { adminActions, signIn, type Auth } from './helpers/admin.js';
import { createAuthTestApp } from './helpers/auth.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';
import { insertUser, resetDatabase } from './helpers/test-db.js';

const ID = (n: number) =>
  `5e0c7a10-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const DESIGN = ID(3);
const MUSIC = ID(5);
const OTHER = ID(10);
const MISSING = '00000000-0000-4000-8000-000000000000';

const NEW_CATEGORY = {
  nameAr: 'الخط العربي',
  nameEn: 'Calligraphy',
  slug: 'calligraphy',
  icon: 'design',
  baseRate: 90,
  basePoints: 130,
  minPoints: 70,
  maxPoints: 400,
};

const otherService = (customCategoryName: string, title: string) => ({
  categoryId: OTHER,
  customCategoryName,
  title,
  description: 'A service under Other, used by the admin suggestion tests.',
  type: 'SESSION',
  durationMinutes: 60,
  level: 'INTERMEDIATE',
  mode: 'ONLINE',
  pricePoints: 100,
});

describe('Admin categories and suggestions (e2e, ADM-02, ADM-03)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const mail = new MemoryMailTransport();
  let admin: User;
  let adminAuth: Auth;
  let memberAuth: Auth;
  const http = () => request(app.getHttpServer());

  /** The suggestion emails (the seed also sends first-service gift emails). */
  const suggestionMails = (email: string) =>
    mail
      .to(email)
      .filter((m) =>
        [
          'Your category suggestion was accepted',
          'تم اعتماد اقتراح التصنيف',
        ].includes(m.subject),
      );

  const services = (auth: Auth, body: object) =>
    http().post('/api/v1/services').set(auth).send(body).expect(201);

  /** Two members offer "Calligraphy" under Other (one typed it differently), one offers "Origami". */
  const seedSuggestions = async () => {
    const reem = await insertUser(dataSource, {
      fullName: 'Reem',
      language: 'ar',
    });
    const samer = await insertUser(dataSource, { fullName: 'Samer' });
    const a = await services(
      await signIn(app, reem),
      otherService('Calligraphy', 'Arabic calligraphy lessons'),
    );
    const b = await services(
      await signIn(app, samer),
      otherService('  calligraphy ', 'Calligraphy for beginners'),
    );
    const c = await services(
      await signIn(app, samer),
      otherService('Origami', 'Paper folding'),
    );
    const list = await http()
      .get('/api/v1/admin/category-suggestions')
      .set(adminAuth)
      .expect(200);
    const byName = (name: string) =>
      list.body.data.find((s: { name: string }) => s.name === name)
        .id as string;
    return {
      reem,
      samer,
      calligraphy: byName('Calligraphy'),
      origami: byName('Origami'),
      services: [a.body.id, b.body.id, c.body.id] as string[],
    };
  };

  /** Adds a category to the member's profile through the real route (POST /me/categories). */
  const addProfileCategory = async (
    member: User,
    categoryId: string,
    customName?: string,
  ) =>
    (
      await http()
        .post('/api/v1/me/categories')
        .set(await signIn(app, member))
        .send({ categoryId, customName })
        .expect(201)
    ).body.id as string;

  const profileRows = (userId: string) =>
    dataSource.query(
      `SELECT "id", "category_id", "custom_name", "name_key", "suggestion_id"
         FROM "user_categories" WHERE "user_id" = $1 ORDER BY "created_at", "id"`,
      [userId],
    ) as Promise<Array<Record<string, unknown>>>;

  const serviceRow = async (id: string) =>
    (
      (await dataSource.query(
        `SELECT "category_id", "custom_category_name", "suggestion_id", "price_points"
           FROM "services" WHERE "id" = $1`,
        [id],
      )) as Array<Record<string, unknown>>
    )[0];

  beforeAll(async () => {
    app = await createAuthTestApp(mail);
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(dataSource);
    mail.clear();
    admin = await insertUser(dataSource, { role: 'ADMIN' });
    adminAuth = await signIn(app, admin);
    memberAuth = await signIn(app, await insertUser(dataSource));
  });

  afterEach(async () => {
    // Categories survive the reset: empty what points at them, drop added
    // rows, put the seed back as it was.
    await resetDatabase(dataSource);
    await dataSource.query(
      `DELETE FROM "categories" WHERE "id"::text NOT LIKE '5e0c7a10-%'`,
    );
    await dataSource
      .getRepository(Category)
      .update({ id: MUSIC }, { isActive: true, maxPoints: 500, icon: 'music' });
  });

  describe('/admin/categories', () => {
    it('GET: every category with pricing, inactive included; members get 403', async () => {
      await dataSource
        .getRepository(Category)
        .update({ id: MUSIC }, { isActive: false });
      const res = await http()
        .get('/api/v1/admin/categories')
        .set(adminAuth)
        .expect(200);
      expect(res.body.data).toHaveLength(10);
      expect(
        res.body.data.find((c: { id: string }) => c.id === MUSIC),
      ).toMatchObject({
        slug: 'music',
        isActive: false,
        baseRate: 80,
        basePoints: 120,
        minPoints: 60,
        maxPoints: 500,
      });
      expect(typeof res.body.data[0].createdAt).toBe('string');

      await http().get('/api/v1/admin/categories').set(memberAuth).expect(403);
    });

    it('POST: creates and logs it; a taken slug or name is 409, a bad body 400', async () => {
      const res = await http()
        .post('/api/v1/admin/categories')
        .set(adminAuth)
        .send(NEW_CATEGORY)
        .expect(201);
      expect(res.body).toMatchObject({
        ...NEW_CATEGORY,
        isOther: false,
        isActive: true,
        sortOrder: 0,
      });
      expect(await adminActions(dataSource)).toMatchObject([
        {
          admin_id: admin.id,
          action: 'CATEGORY_CREATED',
          target_type: 'category',
          target_id: res.body.id,
        },
      ]);

      for (const [field, change] of [
        ['slug', { slug: 'design', nameEn: 'X1', nameAr: 'س١' }],
        ['nameEn', { slug: 'x-one', nameEn: 'Design', nameAr: 'س١' }],
      ] as const) {
        const taken = await http()
          .post('/api/v1/admin/categories')
          .set(adminAuth)
          .send({ ...NEW_CATEGORY, ...change })
          .expect(409);
        expect(taken.body.error).toMatchObject({
          code: 'ALREADY_EXISTS',
          details: [expect.objectContaining({ field })],
        });
      }

      const bad = await http()
        .post('/api/v1/admin/categories')
        .set(adminAuth)
        .send({
          ...NEW_CATEGORY,
          slug: 'new-one',
          nameEn: 'New',
          icon: 'rocket',
        })
        .expect(400);
      expect(bad.body.error.code).toBe('VALIDATION_ERROR');
      expect(await adminActions(dataSource)).toHaveLength(1);
    });

    it('PATCH: edits and logs only what changed', async () => {
      const res = await http()
        .patch(`/api/v1/admin/categories/${MUSIC}`)
        .set(adminAuth)
        .send({ icon: 'general', maxPoints: 450, nameEn: 'Music' })
        .expect(200);
      expect(res.body).toMatchObject({
        id: MUSIC,
        slug: 'music',
        icon: 'general',
        maxPoints: 450,
      });
      expect(await adminActions(dataSource)).toMatchObject([
        {
          action: 'CATEGORY_UPDATED',
          target_id: MUSIC,
          details: {
            changes: {
              icon: { before: 'music', after: 'general' },
              maxPoints: { before: 500, after: 450 },
            },
          },
        },
      ]);

      // Nothing new: no second log row.
      await http()
        .patch(`/api/v1/admin/categories/${MUSIC}`)
        .set(adminAuth)
        .send({ icon: 'general' })
        .expect(200);
      expect(await adminActions(dataSource)).toHaveLength(1);
    });

    it('PATCH: 400 for the slug, for deactivating Other, and for a max below the stored min', async () => {
      const cases: Array<[string, object, string]> = [
        [DESIGN, { slug: 'design-2' }, 'slug'],
        [OTHER, { isActive: false }, 'isActive'],
        [MUSIC, { maxPoints: 59 }, 'maxPoints'],
      ];
      for (const [id, body, field] of cases) {
        const res = await http()
          .patch(`/api/v1/admin/categories/${id}`)
          .set(adminAuth)
          .send(body)
          .expect(400);
        expect(res.body.error).toMatchObject({
          code: 'VALIDATION_ERROR',
          details: [expect.objectContaining({ field })],
        });
      }
      expect(await adminActions(dataSource)).toEqual([]);
    });

    it('PATCH: a name another category uses is 409; an unknown id is 404', async () => {
      const taken = await http()
        .patch(`/api/v1/admin/categories/${MUSIC}`)
        .set(adminAuth)
        .send({ nameEn: 'Design' })
        .expect(409);
      expect(taken.body.error.code).toBe('ALREADY_EXISTS');

      for (const id of [MISSING, 'not-a-uuid']) {
        await http()
          .patch(`/api/v1/admin/categories/${id}`)
          .set(adminAuth)
          .send({ icon: 'music' })
          .expect(404);
      }
    });
  });

  describe('/admin/category-suggestions', () => {
    it('GET: PENDING by default, most requested first; a bad status is 400', async () => {
      await seedSuggestions();
      const res = await http()
        .get('/api/v1/admin/category-suggestions')
        .set(adminAuth)
        .expect(200);
      expect(res.body.meta).toEqual({ page: 1, pageSize: 20, total: 2 });
      expect(res.body.data[0]).toMatchObject({
        name: 'Calligraphy',
        normalizedName: 'calligraphy',
        requestCount: 2,
        status: 'PENDING',
        resultCategory: null,
        reviewedBy: null,
        reviewedAt: null,
      });
      expect(res.body.data[1]).toMatchObject({
        name: 'Origami',
        requestCount: 1,
      });

      const bad = await http()
        .get('/api/v1/admin/category-suggestions?status=DONE')
        .set(adminAuth)
        .expect(400);
      expect(bad.body.error.code).toBe('VALIDATION_ERROR');
      await http()
        .get('/api/v1/admin/category-suggestions')
        .set(memberAuth)
        .expect(403);
    });

    it('approve: creates the category, moves only its services with their price, logs and emails', async () => {
      const seed = await seedSuggestions();
      const res = await http()
        .post(`/api/v1/admin/category-suggestions/${seed.calligraphy}/approve`)
        .set(adminAuth)
        .send(NEW_CATEGORY)
        .expect(200);
      expect(res.body).toMatchObject({
        id: seed.calligraphy,
        status: 'APPROVED',
        resultCategory: { slug: 'calligraphy', nameEn: 'Calligraphy' },
        reviewedBy: { id: admin.id },
      });
      const categoryId = res.body.resultCategory.id as string;

      for (const id of seed.services.slice(0, 2)) {
        expect(await serviceRow(id)).toEqual({
          category_id: categoryId,
          custom_category_name: null,
          suggestion_id: null,
          price_points: 100,
        });
      }
      expect(await serviceRow(seed.services[2])).toMatchObject({
        category_id: OTHER,
        custom_category_name: 'Origami',
      });

      expect(await adminActions(dataSource)).toMatchObject([
        {
          action: 'SUGGESTION_APPROVED',
          target_type: 'category_suggestion',
          target_id: seed.calligraphy,
          details: { categoryId },
        },
      ]);
      const [log] = await adminActions(dataSource);
      expect((log.details.movedServiceIds as string[]).sort()).toEqual(
        seed.services.slice(0, 2).sort(),
      );

      // After commit, one email to each member whose service moved (SRS 13.2).
      await vi.waitFor(() => {
        expect(suggestionMails(seed.reem.email)).toHaveLength(1);
        expect(suggestionMails(seed.samer.email)).toHaveLength(1);
      });
      expect(suggestionMails(seed.reem.email)[0].text).toContain('الخط العربي');
      expect(suggestionMails(seed.samer.email)[0].text).toContain(
        'It is now a new category: Calligraphy',
      );

      // Decided: a second decision is 409.
      const again = await http()
        .post(`/api/v1/admin/category-suggestions/${seed.calligraphy}/reject`)
        .set(adminAuth)
        .expect(409);
      expect(again.body.error.code).toBe('INVALID_STATE_TRANSITION');
    });

    it('approve: a taken slug is 409 and nothing moves (one transaction)', async () => {
      const seed = await seedSuggestions();
      const lina = await insertUser(dataSource, { fullName: 'Lina' });
      const linaRow = await addProfileCategory(lina, OTHER, 'Calligraphy');
      const res = await http()
        .post(`/api/v1/admin/category-suggestions/${seed.calligraphy}/approve`)
        .set(adminAuth)
        .send({ ...NEW_CATEGORY, slug: 'design' })
        .expect(409);
      expect(res.body.error.code).toBe('ALREADY_EXISTS');
      expect(await profileRows(lina.id)).toMatchObject([
        { id: linaRow, category_id: OTHER, suggestion_id: seed.calligraphy },
      ]);
      expect(await serviceRow(seed.services[0])).toMatchObject({
        category_id: OTHER,
        suggestion_id: seed.calligraphy,
      });
      expect(await adminActions(dataSource)).toEqual([]);
    });

    it('merge: moves the services into the category; Other or an inactive one is 400', async () => {
      const seed = await seedSuggestions();
      await dataSource
        .getRepository(Category)
        .update({ id: MUSIC }, { isActive: false });
      for (const categoryId of [OTHER, MUSIC, MISSING]) {
        const bad = await http()
          .post(`/api/v1/admin/category-suggestions/${seed.calligraphy}/merge`)
          .set(adminAuth)
          .send({ categoryId })
          .expect(400);
        expect(bad.body.error.details).toEqual([
          expect.objectContaining({ field: 'categoryId' }),
        ]);
      }

      const res = await http()
        .post(`/api/v1/admin/category-suggestions/${seed.calligraphy}/merge`)
        .set(adminAuth)
        .send({ categoryId: DESIGN })
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'MERGED',
        resultCategory: { id: DESIGN },
      });
      expect(await serviceRow(seed.services[1])).toMatchObject({
        category_id: DESIGN,
        custom_category_name: null,
        suggestion_id: null,
      });
      expect(await adminActions(dataSource)).toMatchObject([
        { action: 'SUGGESTION_MERGED', details: { categoryId: DESIGN } },
      ]);
      await vi.waitFor(() =>
        expect(suggestionMails(seed.samer.email)).toHaveLength(1),
      );
    });

    it('approve: moves the "Other" profile categories too, logs them, and emails every member who suggested it once', async () => {
      const seed = await seedSuggestions();
      // Lina only has it on her profile; Reem has a service and the profile row.
      const lina = await insertUser(dataSource, { fullName: 'Lina' });
      const linaRow = await addProfileCategory(lina, OTHER, 'Calligraphy ');
      const reemRow = await addProfileCategory(seed.reem, OTHER, 'calligraphy');
      const origamiRow = await addProfileCategory(lina, OTHER, 'Origami');

      const res = await http()
        .post(`/api/v1/admin/category-suggestions/${seed.calligraphy}/approve`)
        .set(adminAuth)
        .send(NEW_CATEGORY)
        .expect(200);
      const categoryId = res.body.resultCategory.id as string;

      expect(await notificationRecipients(dataSource, 'SUGGESTION_ACCEPTED', { categoryId, decision: 'APPROVED' }))
        .toEqual([lina.email, seed.reem.email, seed.samer.email].sort((a, b) => a.localeCompare(b)));
      expect(await profileRows(lina.id)).toEqual([
        {
          id: linaRow,
          category_id: categoryId,
          custom_name: null,
          name_key: '',
          suggestion_id: null,
        },
        expect.objectContaining({ id: origamiRow, category_id: OTHER }),
      ]);
      expect(await profileRows(seed.reem.id)).toMatchObject([
        { id: reemRow, category_id: categoryId, custom_name: null },
      ]);
      const [log] = await adminActions(dataSource);
      expect((log.details.movedProfileCategoryIds as string[]).sort()).toEqual(
        [linaRow, reemRow].sort(),
      );

      await vi.waitFor(() => {
        for (const member of [lina, seed.reem, seed.samer]) {
          expect(suggestionMails(member.email)).toHaveLength(1);
        }
      });
      expect(suggestionMails(lina.email)[0].text).toContain(
        'Your profile now shows it instead of "Other".',
      );
      expect(suggestionMails(lina.email)[0].text).not.toContain('services');
      expect(suggestionMails(seed.reem.email)[0].text).toContain('ملفك الشخصي'); // services and profile
      expect(suggestionMails(seed.samer.email)[0].text).toContain(
        'We moved your services into it; their prices stay the same.',
      );
    });

    it('merge into a category the member already has: the "Other" row is removed (no duplicate, no error), one email', async () => {
      const seed = await seedSuggestions();
      const lina = await insertUser(dataSource, { fullName: 'Lina' });
      const linaDesign = await addProfileCategory(lina, DESIGN);
      await addProfileCategory(lina, OTHER, 'Calligraphy');
      const omar = await insertUser(dataSource, { fullName: 'Omar' });
      const omarRow = await addProfileCategory(omar, OTHER, 'calligraphy');

      await http()
        .post(`/api/v1/admin/category-suggestions/${seed.calligraphy}/merge`)
        .set(adminAuth)
        .send({ categoryId: DESIGN })
        .expect(200);

      // Lina keeps exactly one Design row: the one she already had.
      expect(await profileRows(lina.id)).toEqual([
        {
          id: linaDesign,
          category_id: DESIGN,
          custom_name: null,
          name_key: '',
          suggestion_id: null,
        },
      ]);
      // Omar didn't have Design: his row moved.
      expect(await profileRows(omar.id)).toMatchObject([
        { id: omarRow, category_id: DESIGN, custom_name: null, name_key: '' },
      ]);
      const [log] = await adminActions(dataSource);
      expect(log.details.movedProfileCategoryIds).toEqual([omarRow]);
      expect(await notificationRecipients(dataSource, 'SUGGESTION_ACCEPTED', { categoryId: DESIGN, decision: 'MERGED' }))
        .toEqual([lina.email, omar.email, seed.reem.email, seed.samer.email].sort((a, b) => a.localeCompare(b)));

      await vi.waitFor(() => {
        expect(suggestionMails(lina.email)).toHaveLength(1);
        expect(suggestionMails(omar.email)).toHaveLength(1);
      });
      expect(suggestionMails(lina.email)[0].text).toContain(
        'to an existing category',
      );
    });

    it('reject: services stay under Other with their name; unknown is 404', async () => {
      const seed = await seedSuggestions();
      const lina = await insertUser(dataSource, { fullName: 'Lina' });
      await addProfileCategory(lina, OTHER, 'Origami');
      const res = await http()
        .post(`/api/v1/admin/category-suggestions/${seed.origami}/reject`)
        .set(adminAuth)
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'REJECTED',
        resultCategory: null,
        reviewedBy: { id: admin.id },
      });
      expect(await serviceRow(seed.services[2])).toMatchObject({
        category_id: OTHER,
        custom_category_name: 'Origami',
        suggestion_id: seed.origami,
      });
      expect(await adminActions(dataSource)).toMatchObject([
        { action: 'SUGGESTION_REJECTED', target_id: seed.origami },
      ]);
      expect(await profileRows(lina.id)).toMatchObject([
        {
          category_id: OTHER,
          custom_name: 'Origami',
          suggestion_id: seed.origami,
        },
      ]);

      await http()
        .post(`/api/v1/admin/category-suggestions/${MISSING}/reject`)
        .set(adminAuth)
        .expect(404);
    });
  });
});
