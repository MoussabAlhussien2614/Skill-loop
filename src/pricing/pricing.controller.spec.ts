import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { configureApp } from '../app.setup.js';
import { CategoriesService } from '../categories/categories.service.js';
import { Category } from '../categories/category.entity.js';
import { PricingController } from './pricing.controller.js';
import { PricingService } from './pricing.service.js';

const LANGUAGES_ID = '5e0c7a10-0000-4000-8000-000000000001';
const UNKNOWN_ID = '5e0c7a10-0000-4000-8000-0000000000ff';

// The HTTP layer (global pipe and error filter) with the repository mocked: no database.
describe('GET /pricing/quote', () => {
  let app: INestApplication;
  const findOneBy = vi.fn();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [PricingController],
      providers: [
        PricingService,
        CategoriesService,
        { provide: getRepositoryToken(Category), useValue: { findOneBy } },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(() => app.close());

  beforeEach(() => {
    findOneBy.mockReset();
    findOneBy.mockImplementation(({ id }: { id: string }) =>
      Promise.resolve(
        id === LANGUAGES_ID
          ? {
              id,
              baseRate: 20,
              basePoints: 40,
              minPoints: 10,
              maxPoints: 200,
              isActive: true,
            }
          : null,
      ),
    );
  });

  it('returns the quote for a session', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/pricing/quote')
      .query({
        categoryId: LANGUAGES_ID,
        type: 'SESSION',
        durationMinutes: '60',
        level: 'INTERMEDIATE',
      })
      .expect(200);

    expect(res.body).toEqual({
      suggested: 25,
      minAllowed: 20,
      maxAllowed: 30,
      categoryMin: 10,
      categoryMax: 200,
    });
    expect(findOneBy).toHaveBeenCalledWith({
      id: LANGUAGES_ID,
      isActive: true,
    });
  });

  it('answers 400 VALIDATION_ERROR when a session has no level', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/pricing/quote')
      .query({
        categoryId: LANGUAGES_ID,
        type: 'SESSION',
        durationMinutes: '60',
      })
      .expect(400);

    expect(res.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [expect.objectContaining({ field: 'level' })],
    });
    expect(findOneBy).not.toHaveBeenCalled();
  });

  it('answers 400 VALIDATION_ERROR for a duration outside 30/60/90/120', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/pricing/quote')
      .query({
        categoryId: LANGUAGES_ID,
        type: 'SESSION',
        durationMinutes: '45',
        level: 'BEGINNER',
      })
      .expect(400);

    expect(res.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [expect.objectContaining({ field: 'durationMinutes' })],
    });
  });

  it('answers 400 VALIDATION_ERROR when a deliverable has no complexity', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/pricing/quote')
      .query({ categoryId: LANGUAGES_ID, type: 'DELIVERABLE' })
      .expect(400);

    expect(res.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [expect.objectContaining({ field: 'complexity' })],
    });
  });

  it('answers 404 NOT_FOUND for an unknown or inactive category', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/pricing/quote')
      .query({
        categoryId: UNKNOWN_ID,
        type: 'DELIVERABLE',
        complexity: 'SIMPLE',
      })
      .expect(404);

    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', message: 'Category not found' },
    });
  });
});
