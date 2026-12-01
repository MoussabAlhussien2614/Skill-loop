import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { AdminActionsService } from '../admin-actions/admin-actions.service.js';
import { configureApp } from '../app.setup.js';
import { CategoriesService } from '../categories/categories.service.js';
import { Category } from '../categories/category.entity.js';
import { Setting } from '../settings/setting.entity.js';
import { SettingsService } from '../settings/settings.service.js';
import { PricingController } from './pricing.controller.js';
import { PricingService } from './pricing.service.js';

const LANGUAGES_ID = '5e0c7a10-0000-4000-8000-000000000001';
const UNKNOWN_ID = '5e0c7a10-0000-4000-8000-0000000000ff';

/** The settings rows the PricingV13 migration inserts. */
const SETTINGS: Record<string, unknown> = {
  'pricing.level_multiplier': {
    BEGINNER: 1.0,
    INTERMEDIATE: 1.25,
    EXPERT: 1.5,
  },
  'pricing.complexity_multiplier': { SIMPLE: 1.0, MEDIUM: 1.3, COMPLEX: 1.6 },
  'pricing.provider_adjust_percent': 20,
  'services.session_durations': [60, 120],
};

// The HTTP layer (global pipe and error filter) with both repositories mocked: no database.
describe('GET /pricing/quote', () => {
  let app: INestApplication;
  const findOneBy = vi.fn();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [PricingController],
      providers: [
        PricingService,
        CategoriesService,
        SettingsService,
        { provide: AdminActionsService, useValue: {} },
        { provide: getRepositoryToken(Category), useValue: { findOneBy } },
        {
          provide: getRepositoryToken(Setting),
          useValue: {
            findOneBy: ({ key }: { key: string }) =>
              Promise.resolve(
                key in SETTINGS ? { key, value: SETTINGS[key] } : null,
              ),
          },
        },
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
              baseRate: 80,
              basePoints: 120,
              minPoints: 60,
              maxPoints: 500,
              isActive: true,
            }
          : null,
      ),
    );
  });

  it('returns the SRS 7.5 example for a 60-minute Intermediate session', async () => {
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
      suggested: 100,
      minAllowed: 80,
      maxAllowed: 120,
      categoryMin: 60,
      categoryMax: 500,
    });
    expect(findOneBy).toHaveBeenCalledWith({
      id: LANGUAGES_ID,
      isActive: true,
    });
  });

  it('accepts a 120-minute session', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/pricing/quote')
      .query({
        categoryId: LANGUAGES_ID,
        type: 'SESSION',
        durationMinutes: '120',
        level: 'EXPERT',
      })
      .expect(200);

    expect(res.body).toMatchObject({
      suggested: 240,
      minAllowed: 192,
      maxAllowed: 288,
    });
  });

  it('quotes a Medium deliverable with the v1.3 multiplier (156 -> 155)', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/pricing/quote')
      .query({
        categoryId: LANGUAGES_ID,
        type: 'DELIVERABLE',
        complexity: 'MEDIUM',
      })
      .expect(200);

    expect(res.body).toMatchObject({
      suggested: 155,
      minAllowed: 124,
      maxAllowed: 186,
    });
  });

  it.each(['30', '90', '45'])(
    'answers 400 VALIDATION_ERROR for a %s-minute session (only 60 or 120)',
    async (durationMinutes) => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/pricing/quote')
        .query({
          categoryId: LANGUAGES_ID,
          type: 'SESSION',
          durationMinutes,
          level: 'BEGINNER',
        })
        .expect(400);

      expect(res.body).toEqual({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Some fields are invalid',
          details: [
            { field: 'durationMinutes', message: 'Must be one of 60, 120' },
          ],
        },
      });
    },
  );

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
