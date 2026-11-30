import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { AuthTokensService } from '../src/auth/auth-tokens.service.js';
import { Category } from '../src/categories/category.entity.js';
import { MailTransport } from '../src/mail/mail.transport.js';
import { Service } from '../src/services/service.entity.js';
import type { User } from '../src/users/user.entity.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';
import { insertUser, resetDatabase } from './helpers/test-db.js';

const LANGUAGES = '5e0c7a10-0000-4000-8000-000000000001';
const MUSIC = '5e0c7a10-0000-4000-8000-000000000005';
const MISSING = '00000000-0000-4000-8000-000000000000';

type Auth = { Authorization: string };

describe('Matching route (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let member: User;
  let memberAuth: Auth;
  const http = () => request(app.getHttpServer());

  const signIn = async (user: User): Promise<Auth> => {
    const { accessToken } = await app
      .get(AuthTokensService)
      .issueAccess(user.id);
    return { Authorization: `Bearer ${accessToken}` };
  };

  const matches = (query: Record<string, string>, auth: Auth = memberAuth) =>
    http().get('/api/v1/matches').query(query).set(auth);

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
    member = await insertUser(dataSource, {
      fullName: 'Samer',
      pointsAvailable: 90,
    });
    memberAuth = await signIn(member);
    const provider = await insertUser(dataSource, { fullName: 'Reem' });
    const repo = dataSource.getRepository(Service);
    await repo.save(
      repo.create({
        providerId: provider.id,
        categoryId: LANGUAGES,
        title: 'IELTS English speaking',
        description: 'A service used by the matching route tests.',
        type: 'SESSION',
        durationMinutes: 60,
        level: 'INTERMEDIATE',
        mode: 'ONLINE',
        pricePoints: 100,
        suggestedPoints: 100,
      }),
    );
  });

  it('200: a page of Match items with the contract fields', async () => {
    const res = await matches({
      wantCategoryId: LANGUAGES,
      keyword: 'english',
      pageSize: '5',
    }).expect(200);

    expect(res.body.meta).toEqual({ page: 1, pageSize: 5, total: 1 });
    expect(Object.keys(res.body.data[0]).sort()).toEqual(
      [
        'canAfford',
        'isBalanced',
        'isMutual',
        'keywordMatch',
        'mySwapService',
        'pointsDifference',
        'pointsNeeded',
        'service',
      ].sort(),
    );
    expect(res.body.data[0]).toMatchObject({
      service: { title: 'IELTS English speaking', pricePoints: 100 },
      keywordMatch: true,
      isMutual: false,
      isBalanced: false,
      mySwapService: null,
      pointsDifference: null,
      canAfford: false,
      pointsNeeded: 10,
    });
  });

  it('login only: an unverified member gets 200, no login is 401', async () => {
    const unverified = await insertUser(dataSource, {
      fullName: 'New member',
      emailVerifiedAt: null,
      phone: null,
    });
    await matches(
      { wantCategoryId: LANGUAGES },
      await signIn(unverified),
    ).expect(200);

    const res = await http()
      .get('/api/v1/matches')
      .query({ wantCategoryId: LANGUAGES })
      .expect(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it.each([
    ['no wantCategoryId', {}, 'wantCategoryId'],
    [
      'a wantCategoryId that is not a uuid',
      { wantCategoryId: 'languages' },
      'wantCategoryId',
    ],
    ['an unknown category', { wantCategoryId: MISSING }, 'wantCategoryId'],
    [
      'a 1-character keyword',
      { wantCategoryId: LANGUAGES, keyword: 'e' },
      'keyword',
    ],
    [
      'a 51-character keyword',
      { wantCategoryId: LANGUAGES, keyword: 'e'.repeat(51) },
      'keyword',
    ],
    [
      'pageSize over 50',
      { wantCategoryId: LANGUAGES, pageSize: '51' },
      'pageSize',
    ],
  ])('400 VALIDATION_ERROR for %s', async (_label, query, field) => {
    const res = await matches(query as Record<string, string>).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(
      res.body.error.details.map((d: { field: string }) => d.field),
    ).toContain(field);
  });

  it('400 for a deactivated category', async () => {
    const categories = dataSource.getRepository(Category);
    await categories.update({ id: MUSIC }, { isActive: false });
    try {
      const res = await matches({ wantCategoryId: MUSIC }).expect(400);
      expect(res.body.error.details).toEqual([
        { field: 'wantCategoryId', message: 'Must be an active category' },
      ]);
    } finally {
      await categories.update({ id: MUSIC }, { isActive: true });
    }
  });
});
