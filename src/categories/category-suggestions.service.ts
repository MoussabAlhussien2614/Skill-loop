import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { z } from 'zod';
import { AppException } from '../common/app.exception.js';
import { pageOf, skipTake, type Page } from '../common/pagination.js';
import { toUserSummary, type UserSummary } from '../users/user-summary.js';
import type { AdminSuggestionsQuery } from './categories.schemas.js';
import {
  toCategoryResponse,
  type CategoryResponse,
} from './categories.service.js';
import {
  CategorySuggestion,
  type SuggestionStatus,
} from './category-suggestion.entity.js';

/** Spaces trimmed and runs of whitespace made one space, case kept: how the name is shown. */
export function tidyName(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ');
}

/** The grouping key (SRS 6.3): "Calligraphy" and " calligraphy  " are the same suggestion. */
export function normalizeName(name: string): string {
  return tidyName(name).toLowerCase();
}

/** OpenAPI `CategorySuggestion`. */
export interface CategorySuggestionResponse {
  id: string;
  name: string;
  normalizedName: string;
  requestCount: number;
  status: SuggestionStatus;
  resultCategory: CategoryResponse | null;
  reviewedBy: UserSummary | null;
  reviewedAt: Date | null;
  createdAt: Date;
}

export function toSuggestionResponse(
  suggestion: CategorySuggestion,
): CategorySuggestionResponse {
  return {
    id: suggestion.id,
    name: suggestion.name,
    normalizedName: suggestion.normalizedName,
    requestCount: suggestion.requestCount,
    status: suggestion.status,
    resultCategory: suggestion.resultCategory
      ? toCategoryResponse(suggestion.resultCategory)
      : null,
    reviewedBy: suggestion.reviewer ? toUserSummary(suggestion.reviewer) : null,
    reviewedAt: suggestion.reviewedAt,
    createdAt: suggestion.createdAt,
  };
}

/**
 * Category suggestions (SRS 6.3, CAT-04, CAT-05): a member who picks "Other"
 * and types a name counts towards that name's suggestion, and the admin
 * decides. This service owns the suggestion rows; moving the services is
 * done by the admin-suggestions module, which composes the two.
 */
@Injectable()
export class CategorySuggestionsService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Creates the suggestion, or adds 1 to its counter when the same name was
   * already suggested, in one statement (safe under concurrent requests).
   * Runs inside the caller's transaction. Returns the suggestion id.
   *
   * Known gap (approved, 2026-12-01): a name already decided still counts on
   * its row, and the new service stays under "Other".
   */
  async recordUse(manager: EntityManager, name: string): Promise<string> {
    const rows = (await manager.query(
      `INSERT INTO "category_suggestions" ("name", "normalized_name")
       VALUES ($1, $2)
       ON CONFLICT ("normalized_name")
       DO UPDATE SET "request_count" = "category_suggestions"."request_count" + 1,
                     "updated_at" = now()
       RETURNING "id"`,
      [tidyName(name), normalizeName(name)],
    )) as Array<{ id: string }>;
    return rows[0].id;
  }

  /** GET /admin/category-suggestions (ADM-03): most requested first. */
  async list(
    query: AdminSuggestionsQuery,
  ): Promise<Page<CategorySuggestionResponse>> {
    const [rows, total] = await this.dataSource
      .getRepository(CategorySuggestion)
      .findAndCount({
        where: { status: query.status },
        relations: { resultCategory: true, reviewer: true },
        order: { requestCount: 'DESC', createdAt: 'ASC', id: 'ASC' },
        ...skipTake(query),
      });
    return pageOf(rows.map(toSuggestionResponse), total, query);
  }

  /** Dashboard `pendingSuggestions` (ADM-01). */
  countPending(): Promise<number> {
    return this.dataSource
      .getRepository(CategorySuggestion)
      .countBy({ status: 'PENDING' });
  }

  /** The suggestion with its category and reviewer, for an answer. */
  async getResponse(id: string): Promise<CategorySuggestionResponse> {
    const suggestion = await this.dataSource
      .getRepository(CategorySuggestion)
      .findOneOrFail({
        where: { id },
        relations: { resultCategory: true, reviewer: true },
      });
    return toSuggestionResponse(suggestion);
  }

  /**
   * The suggestion, locked for the caller's transaction, if it is still
   * PENDING: 404 when it doesn't exist, 409 INVALID_STATE_TRANSITION once
   * decided. The lock also makes a concurrent `recordUse` wait.
   */
  async lockPending(
    manager: EntityManager,
    id: string,
  ): Promise<CategorySuggestion> {
    if (!z.uuid().safeParse(id).success) throw notFound();
    const suggestion = await manager.getRepository(CategorySuggestion).findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!suggestion) throw notFound();
    if (suggestion.status !== 'PENDING') {
      throw new AppException(
        HttpStatus.CONFLICT,
        'INVALID_STATE_TRANSITION',
        `This suggestion is already ${suggestion.status}`,
      );
    }
    return suggestion;
  }

  /** Saves the admin's decision (SRS 6.3) in the caller's transaction. */
  async decide(
    manager: EntityManager,
    id: string,
    decision: {
      status: Exclude<SuggestionStatus, 'PENDING'>;
      resultCategoryId: string | null;
      adminId: string;
    },
  ): Promise<void> {
    await manager.update(
      CategorySuggestion,
      { id },
      {
        status: decision.status,
        resultCategoryId: decision.resultCategoryId,
        reviewedBy: decision.adminId,
        reviewedAt: new Date(),
      },
    );
  }
}

function notFound(): AppException {
  return new AppException(
    HttpStatus.NOT_FOUND,
    'NOT_FOUND',
    'Category suggestion not found',
  );
}
