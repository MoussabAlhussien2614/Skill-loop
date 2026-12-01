import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type { CategoryIcon } from './categories.constants.js';
import { Category } from './category.entity.js';

/** What GET /categories shows: the OpenAPI `Category` schema, no pricing factors. */
export interface CategoryResponse {
  id: string;
  nameAr: string;
  nameEn: string;
  /** Stable id for links (v1.4.2). */
  slug: string;
  icon: CategoryIcon;
  isOther: boolean;
  sortOrder: number;
}

@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(Category)
    private readonly categories: Repository<Category>,
  ) {}

  /** Active categories in display order (CAT-01, CAT-06). */
  async listActive(): Promise<CategoryResponse[]> {
    const rows = await this.categories.find({
      select: {
        id: true,
        nameAr: true,
        nameEn: true,
        slug: true,
        icon: true,
        isOther: true,
        sortOrder: true,
      },
      where: { isActive: true },
      order: { sortOrder: 'ASC', nameEn: 'ASC' },
    });
    return rows.map(toCategoryResponse);
  }

  /**
   * The full category, pricing factors included, or null when it doesn't
   * exist or is inactive. For other modules (pricing, services): each decides
   * which error a missing category is.
   */
  findActiveById(id: string): Promise<Category | null> {
    return this.categories.findOneBy({ id, isActive: true });
  }

  /**
   * The category whatever its status. For a service edit that keeps a
   * category the admin deactivated later: its pricing factors still apply.
   */
  findById(id: string): Promise<Category | null> {
    return this.categories.findOneBy({ id });
  }
}

/** The OpenAPI `Category` schema, also used inside service cards. */
export function toCategoryResponse(category: Category): CategoryResponse {
  return {
    id: category.id,
    nameAr: category.nameAr,
    nameEn: category.nameEn,
    slug: category.slug,
    icon: category.icon,
    isOther: category.isOther,
    sortOrder: category.sortOrder,
  };
}
