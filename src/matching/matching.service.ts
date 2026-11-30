import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { CategoriesService } from '../categories/categories.service.js';
import { AppException } from '../common/app.exception.js';
import { pageOf, type Page } from '../common/pagination.js';
import { Service } from '../services/service.entity.js';
import { escapeLike } from '../services/services-search.service.js';
import {
  toServiceCard,
  type ServiceWithRelations,
} from '../services/services.responses.js';
import { SettingsService } from '../settings/settings.service.js';
import { User } from '../users/user.entity.js';
import {
  MATCHING_SETTINGS,
  NOT_A_WANT_STATUSES,
} from './matching.constants.js';
import {
  toMatch,
  type MatchResponse,
  type RankedMatch,
} from './matching.responses.js';
import type { MatchesQuery } from './matching.schemas.js';

/**
 * The candidates (SRS 8.3 step 2): the same visibility as GET /services
 * (ACTIVE service, ACTIVE provider, active category), in the wanted category,
 * never the member's own. Parameters: $1 member, $2 category.
 */
const CANDIDATES = `
  FROM "services" s
  JOIN "users" p ON p."id" = s."provider_id"
  JOIN "categories" c ON c."id" = s."category_id"
  WHERE s."category_id" = $2
    AND s."status" = 'ACTIVE'
    AND p."status" = 'ACTIVE'
    AND c."is_active" = true
    AND s."provider_id" <> $1`;

/**
 * One page of results in their final order. Parameters: $1 member,
 * $2 category, $3 keyword pattern or null, $4 balanced percent, $5 offset,
 * $6 limit.
 *
 * - `mine`: the member's ACTIVE services in active categories (what they offer).
 * - `keyword_match`: title or description contains the keyword (step 3).
 * - `swap` (step 4, 5): of my services, those whose category the provider
 *   booked as a receiver (not DECLINED / CANCELLED; for "Other", the same
 *   custom name), the closest price first, then the higher price.
 * - `balanced` (step 6): integers only, so there is no float error at the edge.
 * - Order (step 8): the 4 groups, then balanced, newest, id (stable pages).
 */
const RANKED_PAGE = `
  WITH mine AS (
    SELECT m."id", m."title", m."price_points", m."category_id", mc."is_other",
           lower(btrim(m."custom_category_name")) AS custom_name
    FROM "services" m
    JOIN "categories" mc ON mc."id" = m."category_id"
    WHERE m."provider_id" = $1 AND m."status" = 'ACTIVE' AND mc."is_active" = true
  ),
  candidates AS (
    SELECT s."id", s."provider_id", s."price_points", s."created_at",
           COALESCE(s."title" ILIKE $3 ESCAPE '\\' OR s."description" ILIKE $3 ESCAPE '\\', false) AS keyword_match
    ${CANDIDATES}
  ),
  ranked AS (
    SELECT cand.*,
           swap."id" AS swap_id, swap."title" AS swap_title, swap."price_points" AS swap_price,
           (swap."id" IS NOT NULL
             AND abs(cand."price_points" - swap."price_points") * 100
                 <= $4 * greatest(cand."price_points", swap."price_points")) AS balanced
    FROM candidates cand
    LEFT JOIN LATERAL (
      SELECT m."id", m."title", m."price_points"
      FROM mine m
      WHERE EXISTS (
        SELECT 1
        FROM "bookings" b
        JOIN "services" bs ON bs."id" = b."service_id"
        WHERE b."receiver_id" = cand."provider_id"
          AND b."status" NOT IN (${NOT_A_WANT_STATUSES.map((s) => `'${s}'`).join(', ')})
          AND b."category_id" = m."category_id"
          AND (NOT m."is_other" OR lower(btrim(bs."custom_category_name")) = m.custom_name)
      )
      ORDER BY abs(m."price_points" - cand."price_points"), m."price_points" DESC, m."id"
      LIMIT 1
    ) swap ON true
  )
  SELECT "id", keyword_match, swap_id, swap_title, swap_price, balanced
  FROM ranked
  ORDER BY
    CASE
      WHEN swap_id IS NOT NULL AND keyword_match THEN 1
      WHEN keyword_match THEN 2
      WHEN swap_id IS NOT NULL THEN 3
      ELSE 4
    END,
    balanced DESC,
    "created_at" DESC,
    "id" DESC
  OFFSET $5 LIMIT $6`;

interface RankedRow {
  id: string;
  keyword_match: boolean;
  swap_id: string | null;
  swap_title: string | null;
  swap_price: number | null;
  balanced: boolean;
}

/**
 * "Find a swap" (SRS 8.3, GET /matches). Nothing is stored for matching: the
 * member names the category each time, and what they offer is their ACTIVE
 * services. "Perfect swap" is read from the provider's past bookings as a
 * receiver, never from stated wants (the platform stores none).
 *
 * Owns no table: one read-only ranking query over services, users,
 * categories and bookings (the second read-only exception in HANDOFF), so the
 * order and the pages are exact.
 */
@Injectable()
export class MatchingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly categories: CategoriesService,
    private readonly settings: SettingsService,
  ) {}

  async find(
    memberId: string,
    query: MatchesQuery,
  ): Promise<Page<MatchResponse>> {
    if (!(await this.categories.findActiveById(query.wantCategoryId))) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        'Some fields are invalid',
        [{ field: 'wantCategoryId', message: 'Must be an active category' }],
      );
    }
    const keyword = query.keyword ? `%${escapeLike(query.keyword)}%` : null;
    const balancedPercent = await this.settings.getNumber(
      MATCHING_SETTINGS.balancedPercent,
    );

    const [member, rows, counted] = await Promise.all([
      this.dataSource.getRepository(User).findOne({
        select: { id: true, pointsAvailable: true },
        where: { id: memberId },
      }),
      this.dataSource.query(RANKED_PAGE, [
        memberId,
        query.wantCategoryId,
        keyword,
        balancedPercent,
        (query.page - 1) * query.pageSize,
        query.pageSize,
      ]) as Promise<RankedRow[]>,
      this.dataSource.query(`SELECT count(*) AS total ${CANDIDATES}`, [
        memberId,
        query.wantCategoryId,
      ]) as Promise<Array<{ total: string }>>,
    ]);
    const pointsAvailable = member?.pointsAvailable ?? 0;
    const cards = await this.loadCards(rows.map((row) => row.id));

    const data = rows.flatMap((row) => {
      const service = cards.get(row.id);
      // Gone between the two queries (e.g. paused just now): skip it.
      return service
        ? [toMatch(toServiceCard(service), toRanked(row), pointsAvailable)]
        : [];
    });
    return pageOf(data, Number(counted[0]?.total ?? 0), query);
  }

  /** The page's cards in one query, keyed by id (the ranking query fixes the order). */
  private async loadCards(
    ids: string[],
  ): Promise<Map<string, ServiceWithRelations>> {
    if (ids.length === 0) return new Map();
    const services = (await this.dataSource.getRepository(Service).find({
      where: { id: In(ids) },
      relations: { provider: true, category: true },
    })) as ServiceWithRelations[];
    return new Map(services.map((service) => [service.id, service]));
  }
}

function toRanked(row: RankedRow): RankedMatch {
  return {
    keywordMatch: row.keyword_match,
    isBalanced: row.balanced,
    mySwapService:
      row.swap_id !== null
        ? {
            id: row.swap_id,
            title: row.swap_title as string,
            pricePoints: Number(row.swap_price),
          }
        : null,
  };
}
