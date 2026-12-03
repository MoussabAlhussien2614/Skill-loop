import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { pageOf, type Page } from '../common/pagination.js';
import { Service } from './service.entity.js';
import type { SearchSort } from './services.constants.js';
import {
  toServiceCard,
  type ServiceCardResponse,
  type ServiceWithRelations,
} from './services.responses.js';
import type { SearchServicesQuery } from './services.schemas.js';

/** `\`, `%` and `_` typed by the user match themselves, not LIKE wildcards. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/** ORDER BY for each `sort` (SRS 8.2, SRCH-03). `id` always comes last, so pages are stable. */
const ORDER_BY: Record<SearchSort, Array<[string, 'ASC' | 'DESC']>> = {
  rating: [
    ['service.ratingAvg', 'DESC'],
    ['service.ratingCount', 'DESC'],
    ['service.createdAt', 'DESC'],
  ],
  newest: [['service.createdAt', 'DESC']],
  price_asc: [
    ['service.pricePoints', 'ASC'],
    ['service.createdAt', 'DESC'],
  ],
  price_desc: [
    ['service.pricePoints', 'DESC'],
    ['service.createdAt', 'DESC'],
  ],
};

/**
 * GET /services (SRS 8.1, 8.2): the same results for everyone. Only ACTIVE
 * services (SRV-07) of ACTIVE providers (SRV-11) in active categories (CAT-06).
 */
@Injectable()
export class ServicesSearchService {
  constructor(private readonly dataSource: DataSource) {}

  async search(query: SearchServicesQuery): Promise<Page<ServiceCardResponse>> {
    const qb = this.dataSource
      .getRepository(Service)
      .createQueryBuilder('service')
      .innerJoinAndSelect('service.provider', 'provider')
      .innerJoinAndSelect('service.category', 'category')
      .where(`service.status = 'ACTIVE'`)
      .andWhere(`provider.status = 'ACTIVE'`)
      .andWhere('category.isActive = true');

    if (query.q) {
      qb.andWhere(
        `(service.title ILIKE :q ESCAPE '\\' OR service.description ILIKE :q ESCAPE '\\')`,
        { q: `%${escapeLike(query.q)}%` },
      );
    }
    if (query.categoryId)
      qb.andWhere('service.categoryId = :categoryId', {
        categoryId: query.categoryId,
      });
    if (query.type) qb.andWhere('service.type = :type', { type: query.type });
    if (query.level)
      qb.andWhere('service.level = :level', { level: query.level });
    if (query.complexity)
      qb.andWhere('service.complexity = :complexity', {
        complexity: query.complexity,
      });
    if (query.mode) qb.andWhere('service.mode = :mode', { mode: query.mode });
    if (query.minPrice !== undefined)
      qb.andWhere('service.pricePoints >= :minPrice', {
        minPrice: query.minPrice,
      });
    if (query.maxPrice !== undefined)
      qb.andWhere('service.pricePoints <= :maxPrice', {
        maxPrice: query.maxPrice,
      });

    for (const [column, direction] of ORDER_BY[query.sort]) {
      qb.addOrderBy(column, direction);
    }
    qb.addOrderBy('service.id', 'DESC');

    // Only many-to-one joins, so one row per service: plain OFFSET / LIMIT is exact.
    const [rows, total] = await qb
      .offset((query.page - 1) * query.pageSize)
      .limit(query.pageSize)
      .getManyAndCount();
    return pageOf(
      (rows as ServiceWithRelations[]).map(toServiceCard),
      total,
      query,
    );
  }
}
