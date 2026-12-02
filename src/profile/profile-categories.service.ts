import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Category } from '../categories/category.entity.js';
import { toCategoryResponse, type CategoryResponse } from '../categories/categories.service.js';
import { CategorySuggestionsService, normalizeName, tidyName } from '../categories/category-suggestions.service.js';
import { AppException } from '../common/app.exception.js';
import { SettingsService } from '../settings/settings.service.js';
import { User } from '../users/user.entity.js';
import type { AddProfileCategoryInput } from './profile.schemas.js';
import { UserCategory } from './user-category.entity.js';

export const MAX_PROFILE_CATEGORIES_SETTING = 'limits.max_profile_categories';

/** The `ProfileCategory` schema of the OpenAPI (the old `Skill` without `kind`). */
export interface ProfileCategoryResponse {
  id: string;
  category: CategoryResponse;
  customName: string | null;
}

const toProfileCategory = (row: UserCategory, category: Category): ProfileCategoryResponse => ({
  id: row.id,
  category: toCategoryResponse(category),
  customName: row.customName,
});

function validationError(field: string, message: string): AppException {
  return new AppException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Some fields are invalid', [
    { field, message },
  ]);
}

@Injectable()
export class ProfileCategoriesService {
  constructor(
    @InjectRepository(UserCategory) private readonly rows: Repository<UserCategory>,
    private readonly dataSource: DataSource,
    private readonly settings: SettingsService,
    private readonly suggestions: CategorySuggestionsService,
  ) {}

  /**
   * PROF-03. A member's categories in the order they were added. Also the read API for other
   * modules (the public profile). Categories the admin deactivated stay hidden.
   */
  async listFor(userId: string): Promise<ProfileCategoryResponse[]> {
    const rows = await this.rows.find({
      where: { userId, category: { isActive: true } },
      relations: { category: true },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    return rows.flatMap((row) => (row.category ? [toProfileCategory(row, row.category)] : []));
  }

  /** PROF-03, PROF-04, CAT-04. Independent of services: no service is needed first. */
  async add(userId: string, input: AddProfileCategoryInput): Promise<ProfileCategoryResponse> {
    return this.dataSource.transaction(async (manager) => {
      // Lock the member's row: their requests run one after another, so the checks below cannot race.
      await manager.findOne(User, { where: { id: userId }, lock: { mode: 'pessimistic_write' } });

      const category = await manager.findOneBy(Category, { id: input.categoryId, isActive: true });
      if (!category) throw new AppException(404, 'NOT_FOUND', 'Category not found');

      const customName = this.customNameFor(category, input.customName);
      const nameKey = customName === null ? '' : normalizeName(customName);

      const duplicates = await manager.countBy(UserCategory, { userId, categoryId: category.id, nameKey });
      if (duplicates > 0) {
        throw new AppException(409, 'ALREADY_EXISTS', 'This category is already on your profile');
      }

      const limit = await this.settings.getNumber(MAX_PROFILE_CATEGORIES_SETTING, manager);
      const visible = await manager
        .createQueryBuilder(UserCategory, 'uc')
        .innerJoin('uc.category', 'c')
        .where('uc.userId = :userId', { userId })
        .andWhere('c.isActive = true')
        .getCount();
      if (visible >= limit) {
        throw new AppException(422, 'LIMIT_REACHED', `You can have at most ${limit} categories on your profile`);
      }

      // Only now does the name count towards its suggestion, so a refused request never inflates it.
      const suggestionId = customName === null ? null : await this.suggestions.recordUse(manager, customName);
      const row = await manager.save(
        manager.create(UserCategory, { userId, categoryId: category.id, customName, nameKey, suggestionId }),
      );
      return toProfileCategory(row, category);
    });
  }

  async remove(userId: string, id: string): Promise<void> {
    // Someone else's row answers like a missing one. The suggestion counter is not lowered:
    // it counts how many times a name was asked for.
    const result = await this.rows.delete({ id, userId });
    if (!result.affected) throw new AppException(404, 'NOT_FOUND', 'Category not found');
  }

  /** "Other" needs a custom name, every other category refuses one. Returns the tidied name or null. */
  private customNameFor(category: Category, customName: string | undefined): string | null {
    if (category.isOther) {
      if (customName === undefined) {
        throw validationError('customName', 'Required for the "Other" category');
      }
      return tidyName(customName);
    }
    if (customName !== undefined) {
      throw validationError('customName', 'Only allowed for the "Other" category');
    }
    return null;
  }
}