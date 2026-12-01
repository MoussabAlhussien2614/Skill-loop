import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, Not, type EntityManager } from 'typeorm';
import { z } from 'zod';
import { changedFields } from '../admin-actions/admin-actions.constants.js';
import { AdminActionsService } from '../admin-actions/admin-actions.service.js';
import { AppException } from '../common/app.exception.js';
import type {
  ApproveSuggestionInput,
  CreateCategoryInput,
  UpdateCategoryInput,
} from './categories.schemas.js';
import {
  toCategoryResponse,
  type CategoryResponse,
} from './categories.service.js';
import { Category } from './category.entity.js';

/** OpenAPI `AdminCategory`: `Category` + pricing factors, status and dates. */
export interface AdminCategoryResponse extends CategoryResponse {
  baseRate: number;
  basePoints: number;
  minPoints: number;
  maxPoints: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export function toAdminCategory(category: Category): AdminCategoryResponse {
  return {
    ...toCategoryResponse(category),
    baseRate: category.baseRate,
    basePoints: category.basePoints,
    minPoints: category.minPoints,
    maxPoints: category.maxPoints,
    isActive: category.isActive,
    createdAt: category.createdAt,
    updatedAt: category.updatedAt,
  };
}

/** The fields an admin edit can change, and the log compares. */
const EDITABLE = [
  'nameAr',
  'nameEn',
  'icon',
  'baseRate',
  'basePoints',
  'minPoints',
  'maxPoints',
  'isActive',
  'sortOrder',
] as const;

/**
 * Categories in the admin panel (SRS 14, ADM-02, CAT-02, CAT-03, CAT-06).
 * Every write is logged in `admin_actions` in the same transaction.
 */
@Injectable()
export class AdminCategoriesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly adminActions: AdminActionsService,
  ) {}

  /** GET /admin/categories: every category, inactive included, in display order. */
  async list(): Promise<AdminCategoryResponse[]> {
    const rows = await this.dataSource.getRepository(Category).find({
      order: { sortOrder: 'ASC', nameEn: 'ASC' },
    });
    return rows.map(toAdminCategory);
  }

  /** POST /admin/categories. Never an "Other": there is exactly one (CAT-03). */
  async create(
    adminId: string,
    input: CreateCategoryInput,
  ): Promise<AdminCategoryResponse> {
    const category = await this.dataSource.transaction(async (manager) => {
      const saved = await this.insert(manager, input);
      await this.adminActions.log(manager, {
        adminId,
        action: 'CATEGORY_CREATED',
        targetType: 'category',
        targetId: saved.id,
        details: { values: input },
      });
      return saved;
    });
    return toAdminCategory(category);
  }

  /**
   * Inserts a category in the caller's transaction (create, and approving a
   * suggestion). A name or slug already used is 409 ALREADY_EXISTS; the
   * unique indexes catch a concurrent duplicate the same way.
   */
  async insert(
    manager: EntityManager,
    input: CreateCategoryInput | ApproveSuggestionInput,
  ): Promise<Category> {
    await this.assertFree(manager, {
      nameAr: input.nameAr,
      nameEn: input.nameEn,
      slug: input.slug,
    });
    const repo = manager.getRepository(Category);
    return repo.save(repo.create({ ...input, isOther: false }));
  }

  /**
   * PATCH /admin/categories/{id}. Existing services keep their price; the new
   * limits apply on their next price edit. Logs only when something changed.
   */
  async update(
    adminId: string,
    categoryId: string,
    input: UpdateCategoryInput,
  ): Promise<AdminCategoryResponse> {
    if (!z.uuid().safeParse(categoryId).success) throw notFound();
    await this.dataSource.transaction(async (manager) => {
      const category = await manager.getRepository(Category).findOne({
        where: { id: categoryId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!category) throw notFound();
      if (category.isOther && input.isActive === false) {
        throw validationError(
          'isActive',
          'The Other category cannot be deactivated',
        );
      }
      const minPoints = input.minPoints ?? category.minPoints;
      const maxPoints = input.maxPoints ?? category.maxPoints;
      if (maxPoints < minPoints) {
        throw validationError(
          'maxPoints',
          `Must be at least minPoints (${minPoints})`,
        );
      }

      const changes = changedFields(
        pick(category),
        pick(input as Partial<Category>),
      );
      if (Object.keys(changes).length === 0) return;
      await this.assertFree(
        manager,
        {
          nameAr: changes.nameAr ? input.nameAr : undefined,
          nameEn: changes.nameEn ? input.nameEn : undefined,
        },
        categoryId,
      );
      await manager.update(
        Category,
        { id: categoryId },
        Object.fromEntries(
          Object.entries(changes).map(([field, { after }]) => [field, after]),
        ),
      );
      await this.adminActions.log(manager, {
        adminId,
        action: 'CATEGORY_UPDATED',
        targetType: 'category',
        targetId: categoryId,
        details: { changes },
      });
    });
    const category = await this.dataSource
      .getRepository(Category)
      .findOneByOrFail({ id: categoryId });
    return toAdminCategory(category);
  }

  /** 409 ALREADY_EXISTS, naming the field, when another category uses one of the values. */
  private async assertFree(
    manager: EntityManager,
    values: Partial<Record<'nameAr' | 'nameEn' | 'slug', string>>,
    exceptId?: string,
  ): Promise<void> {
    const repo = manager.getRepository(Category);
    for (const [field, value] of Object.entries(values)) {
      if (value === undefined) continue;
      const taken = await repo.exists({
        where: {
          [field]: value,
          ...(exceptId ? { id: Not(exceptId) } : {}),
        },
      });
      if (taken) {
        throw new AppException(
          HttpStatus.CONFLICT,
          'ALREADY_EXISTS',
          'This item already exists',
          [{ field, message: 'Another category already uses this value' }],
        );
      }
    }
  }
}

function pick(values: Partial<Category>): Record<string, unknown> {
  return Object.fromEntries(
    EDITABLE.filter((field) => values[field] !== undefined).map((field) => [
      field,
      values[field],
    ]),
  );
}

function notFound(): AppException {
  return new AppException(
    HttpStatus.NOT_FOUND,
    'NOT_FOUND',
    'Category not found',
  );
}

export function validationError(field: string, message: string): AppException {
  return new AppException(
    HttpStatus.BAD_REQUEST,
    'VALIDATION_ERROR',
    'Some fields are invalid',
    [{ field, message }],
  );
}
