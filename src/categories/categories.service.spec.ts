import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { CategoriesService } from './categories.service.js';
import { Category } from './category.entity.js';

describe('CategoriesService.listActive', () => {
  it('asks for active categories in sort order and returns no pricing factors', async () => {
    // Even if the repository hands back a full row, the response keeps only the public fields.
    const find = vi.fn().mockResolvedValue([
      {
        id: 'c1',
        nameAr: 'اللغات',
        nameEn: 'Languages',
        slug: 'languages',
        icon: 'languages',
        isOther: false,
        sortOrder: 3,
        baseRate: 20,
        basePoints: 40,
        minPoints: 10,
        maxPoints: 200,
        isActive: true,
      },
    ]);
    const moduleRef = await Test.createTestingModule({
      providers: [
        CategoriesService,
        { provide: getRepositoryToken(Category), useValue: { find } },
      ],
    }).compile();

    const result = await moduleRef.get(CategoriesService).listActive();

    expect(result).toEqual([
      {
        id: 'c1',
        nameAr: 'اللغات',
        nameEn: 'Languages',
        slug: 'languages',
        icon: 'languages',
        isOther: false,
        sortOrder: 3,
      },
    ]);
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { isActive: true },
        order: { sortOrder: 'ASC', nameEn: 'ASC' },
      }),
    );
  });
});
