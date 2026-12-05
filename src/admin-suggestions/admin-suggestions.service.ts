import { Injectable, Logger } from '@nestjs/common';
import { DataSource, In, type EntityManager } from 'typeorm';
import { AdminActionsService } from '../admin-actions/admin-actions.service.js';
import {
  AdminCategoriesService,
  validationError,
} from '../categories/admin-categories.service.js';
import type {
  AdminSuggestionsQuery,
  ApproveSuggestionInput,
  MergeSuggestionInput,
} from '../categories/categories.schemas.js';
import { CategoriesService } from '../categories/categories.service.js';
import type { Category } from '../categories/category.entity.js';
import {
  CategorySuggestionsService,
  type CategorySuggestionResponse,
} from '../categories/category-suggestions.service.js';
import type { Page } from '../common/pagination.js';
import type { SuggestionDecision } from '../mail/category-mail-templates.js';
import { MailService } from '../mail/mail.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { ProfileCategoriesService } from '../profile/profile-categories.service.js';
import { AdminServicesService } from '../services/admin-services.service.js';
import { User } from '../users/user.entity.js';

interface Moved {
  suggestionName: string;
  category: Category;
  providerIds: string[];
  /** Members whose "Other" profile row moved or was removed as a duplicate. */
  profileUserIds: string[];
}

/**
 * The admin's decision on a category suggestion (SRS 14, ADM-03, CAT-05).
 * Composes the owning modules in one transaction: categories (the new
 * category and the suggestion row), services (the moved services) and
 * profile (the moved "Other" profile categories, SRS 5.3), then logs it
 * (ADM-11) and, after commit, emails the members who suggested it (SRS 13.2).
 */
@Injectable()
export class AdminSuggestionsService {
  private readonly logger = new Logger(AdminSuggestionsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly suggestions: CategorySuggestionsService,
    private readonly adminCategories: AdminCategoriesService,
    private readonly categories: CategoriesService,
    private readonly services: AdminServicesService,
    private readonly profileCategories: ProfileCategoriesService,
    private readonly adminActions: AdminActionsService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
  ) {}

  list(
    query: AdminSuggestionsQuery,
  ): Promise<Page<CategorySuggestionResponse>> {
    return this.suggestions.list(query);
  }

  /** Approve: a new category; the suggestion's services and profile categories move into it. */
  async approve(
    adminId: string,
    suggestionId: string,
    input: ApproveSuggestionInput,
  ): Promise<CategorySuggestionResponse> {
    const moved = await this.dataSource.transaction(
      async (manager): Promise<Moved> => {
        const suggestion = await this.suggestions.lockPending(
          manager,
          suggestionId,
        );
        const category = await this.adminCategories.insert(manager, input);
        const services = await this.services.moveFromSuggestion(
          manager,
          suggestionId,
          category.id,
        );
        const profile = await this.profileCategories.moveFromSuggestion(
          manager,
          suggestionId,
          category.id,
        );
        await this.suggestions.decide(manager, suggestionId, {
          status: 'APPROVED',
          resultCategoryId: category.id,
          adminId,
        });
        await this.adminActions.log(manager, {
          adminId,
          action: 'SUGGESTION_APPROVED',
          targetType: 'category_suggestion',
          targetId: suggestionId,
          details: {
            categoryId: category.id,
            movedServiceIds: services.map((s) => s.id),
            movedProfileCategoryIds: profile.movedIds,
          },
        });
        const moved = {
          suggestionName: suggestion.name,
          category,
          providerIds: services.map((s) => s.providerId),
          profileUserIds: profile.userIds,
        };
        await this.record(manager, 'APPROVED', moved);
        return moved;
      },
    );
    this.notify('APPROVED', moved);
    return this.suggestions.getResponse(suggestionId);
  }

  /**
   * Merge into an existing category. The target must be active and not
   * "Other": 400 on `categoryId` otherwise (404 is for the suggestion).
   */
  async merge(
    adminId: string,
    suggestionId: string,
    input: MergeSuggestionInput,
  ): Promise<CategorySuggestionResponse> {
    const moved = await this.dataSource.transaction(
      async (manager): Promise<Moved> => {
        const suggestion = await this.suggestions.lockPending(
          manager,
          suggestionId,
        );
        const category = await this.categories.findById(input.categoryId);
        if (!category || !category.isActive || category.isOther) {
          throw validationError(
            'categoryId',
            'Must be an active category other than "Other"',
          );
        }
        const services = await this.services.moveFromSuggestion(
          manager,
          suggestionId,
          category.id,
        );
        const profile = await this.profileCategories.moveFromSuggestion(
          manager,
          suggestionId,
          category.id,
        );
        await this.suggestions.decide(manager, suggestionId, {
          status: 'MERGED',
          resultCategoryId: category.id,
          adminId,
        });
        await this.adminActions.log(manager, {
          adminId,
          action: 'SUGGESTION_MERGED',
          targetType: 'category_suggestion',
          targetId: suggestionId,
          details: {
            categoryId: category.id,
            movedServiceIds: services.map((s) => s.id),
            movedProfileCategoryIds: profile.movedIds,
          },
        });
        const moved = {
          suggestionName: suggestion.name,
          category,
          providerIds: services.map((s) => s.providerId),
          profileUserIds: profile.userIds,
        };
        await this.record(manager, 'MERGED', moved);
        return moved;
      },
    );
    this.notify('MERGED', moved);
    return this.suggestions.getResponse(suggestionId);
  }

  /** Reject: services and profile categories stay under "Other" with their custom name. */
  async reject(
    adminId: string,
    suggestionId: string,
  ): Promise<CategorySuggestionResponse> {
    await this.dataSource.transaction(async (manager) => {
      await this.suggestions.lockPending(manager, suggestionId);
      await this.suggestions.decide(manager, suggestionId, {
        status: 'REJECTED',
        resultCategoryId: null,
        adminId,
      });
      await this.adminActions.log(manager, {
        adminId,
        action: 'SUGGESTION_REJECTED',
        targetType: 'category_suggestion',
        targetId: suggestionId,
      });
    });
    return this.suggestions.getResponse(suggestionId);
  }

  private record(manager: EntityManager, decision: 'APPROVED' | 'MERGED', moved: Moved) {
    return this.notifications.notify(manager, {
      userIds: [...moved.providerIds, ...moved.profileUserIds],
      type: 'SUGGESTION_ACCEPTED',
      data: { decision, categoryId: moved.category.id, categoryNameAr: moved.category.nameAr, categoryNameEn: moved.category.nameEn },
    });
  }

  /**
   * After commit: one email per member who suggested it (SRS 13.2), the
   * union of service owners and profile-row owners. Never throws.
   */
  private notify(decision: 'APPROVED' | 'MERGED', moved: Moved): void {
    const providers = new Set(moved.providerIds);
    const profiles = new Set(moved.profileUserIds);
    const ids = [...new Set([...providers, ...profiles])];
    if (ids.length === 0) return;
    const whatMoved = (id: string): SuggestionDecision['moved'] =>
      !providers.has(id) ? 'PROFILE' : profiles.has(id) ? 'BOTH' : 'SERVICES';
    void this.dataSource
      .getRepository(User)
      .findBy({ id: In(ids) })
      .then((users) => {
        for (const user of users) {
          void this.mail.sendSuggestionDecided(user, {
            decision,
            suggestionName: moved.suggestionName,
            categoryNameAr: moved.category.nameAr,
            categoryNameEn: moved.category.nameEn,
            moved: whatMoved(user.id),
          });
        }
      })
      .catch((error: unknown) =>
        this.logger.error(
          `Suggestion emails not sent: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
  }
}
