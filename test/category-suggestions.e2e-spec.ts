import { Test, type TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { CategoriesModule } from '../src/categories/categories.module.js';
import { CategorySuggestion } from '../src/categories/category-suggestion.entity.js';
import { CategorySuggestionsService } from '../src/categories/category-suggestions.service.js';
import { resetDatabase, testDatabaseModule } from './helpers/test-db.js';

describe('Category suggestions (real database, CAT-04)', () => {
  let moduleRef: TestingModule;
  let dataSource: DataSource;
  let suggestions: CategorySuggestionsService;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [testDatabaseModule(), CategoriesModule],
    }).compile();
    dataSource = moduleRef.get(DataSource);
    suggestions = moduleRef.get(CategorySuggestionsService);
  });

  afterAll(() => moduleRef.close());

  beforeEach(() => resetDatabase(dataSource));

  const record = (name: string) =>
    dataSource.transaction((m) => suggestions.recordUse(m, name));
  const rows = () =>
    dataSource
      .getRepository(CategorySuggestion)
      .find({ order: { name: 'ASC' } });

  it('creates a PENDING suggestion with the name as first typed', async () => {
    const id = await record('  Arabic   Calligraphy ');

    expect(await rows()).toMatchObject([
      {
        id,
        name: 'Arabic Calligraphy',
        normalizedName: 'arabic calligraphy',
        requestCount: 1,
        status: 'PENDING',
      },
    ]);
  });

  it('counts the same name typed differently as one suggestion', async () => {
    const first = await record('Calligraphy');
    const second = await record(' calligraphy  ');

    expect(second).toBe(first);
    expect(await rows()).toMatchObject([
      { name: 'Calligraphy', normalizedName: 'calligraphy', requestCount: 2 },
    ]);
  });

  it('keeps one row and the right count under concurrent requests', async () => {
    await Promise.all(Array.from({ length: 8 }, () => record('Pottery')));

    expect(await rows()).toMatchObject([{ requestCount: 8 }]);
  });

  it('is rolled back with the caller transaction', async () => {
    await expect(
      dataSource.transaction(async (m) => {
        await suggestions.recordUse(m, 'Origami');
        throw new Error('caller failed');
      }),
    ).rejects.toThrow('caller failed');

    expect(await rows()).toEqual([]);
  });
});
