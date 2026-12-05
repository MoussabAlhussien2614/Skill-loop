import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { z } from 'zod';
import { CategoriesService } from '../categories/categories.service.js';
import type { Category } from '../categories/category.entity.js';
import {
  CategorySuggestionsService,
  normalizeName,
  tidyName,
} from '../categories/category-suggestions.service.js';
import { AppException } from '../common/app.exception.js';
import { pageOf, skipTake, type Page } from '../common/pagination.js';
import { MailService } from '../mail/mail.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type {
  Complexity,
  ServiceType,
  SessionLevel,
} from '../pricing/pricing.constants.js';
import { isPriceAllowed, type PricingInput } from '../pricing/pricing.js';
import {
  PricingService,
  type PricingConfig,
} from '../pricing/pricing.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { User } from '../users/user.entity.js';
import { assertVerifiedMember } from '../users/verified-member.js';
import { GiftsService, type GiftOutcome } from '../wallet/gifts.service.js';
import { Service } from './service.entity.js';
import {
  ALLOWED_STATUS_CHANGES,
  MAX_ACTIVE_SERVICES_SETTING,
  type ServiceStatus,
} from './services.constants.js';
import {
  ServiceCardResponse,
  toService,
  toServiceCard,
  type CreateServiceResponse,
  type ServiceResponse,
  type ServiceWithRelations,
} from './services.responses.js';
import type {
  CreateServiceInput,
  MyServicesQuery,
  UpdateServiceInput,
} from './services.schemas.js';

/** The columns the price formula reads (SRS 3.3). */
interface PricedFields {
  type: ServiceType;
  durationMinutes: number | null;
  level: SessionLevel | null;
  complexity: Complexity | null;
}

const SESSION_ONLY = ['durationMinutes', 'level', 'mode'] as const;
const DELIVERABLE_ONLY = ['deliveryDays', 'complexity'] as const;
/** Any of these in an edit re-checks the price (SRV-R1). */
const PRICING_FIELDS = [
  'categoryId',
  'durationMinutes',
  'level',
  'complexity',
  'pricePoints',
] as const;

/**
 * Services (SRS 7): create, edit, status, details and "my services". Search
 * is ServicesSearchService. Every write that depends on a count or a status
 * runs in one transaction on locked rows, so concurrent requests can't get
 * past the active-services limit (SRV-10) or skip a status rule.
 */
@Injectable()
export class ServicesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly categories: CategoriesService,
    private readonly suggestions: CategorySuggestionsService,
    private readonly pricing: PricingService,
    private readonly settings: SettingsService,
    private readonly gifts: GiftsService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
  ) { }

  /**
   * POST /services (SRV-01, SRV-02, SRV-10, SRV-12, SRV-R1). The service and
   * the first-service gift are saved together; the gift email goes after commit.
   */
  async create(
    userId: string,
    input: CreateServiceInput,
  ): Promise<CreateServiceResponse> {
    const config = await this.pricing.config();
    const category = await this.activeCategory(input.categoryId);
    const customName = this.customNameFor(category, input.customCategoryName);
    const fields: PricedFields =
      input.type === 'SESSION'
        ? {
          type: 'SESSION',
          durationMinutes: input.durationMinutes,
          level: input.level,
          complexity: null,
        }
        : {
          type: 'DELIVERABLE',
          durationMinutes: null,
          level: null,
          complexity: input.complexity,
        };
    const suggestedPoints = this.checkPrice(
      category,
      fields,
      input.pricePoints,
      config,
    );

    const { serviceId, user, gift } = await this.dataSource.transaction(
      async (manager) => {
        // Locking the member makes their concurrent creates run one at a time,
        // so the count below can't be passed by two requests at once.
        const user = await this.lockUser(manager, userId);
        assertVerifiedMember(user);
        await this.assertBelowActiveLimit(manager, userId);

        const suggestionId = customName
          ? await this.suggestions.recordUse(manager, customName)
          : null;
        const inserted = await manager.getRepository(Service).insert({
          providerId: userId,
          categoryId: category.id,
          customCategoryName: customName,
          suggestionId,
          title: input.title,
          description: input.description,
          type: input.type,
          durationMinutes: fields.durationMinutes,
          level: fields.level,
          mode: input.type === 'SESSION' ? input.mode : null,
          deliveryDays:
            input.type === 'DELIVERABLE' ? input.deliveryDays : null,
          complexity: fields.complexity,
          pricePoints: input.pricePoints,
          suggestedPoints,
        });
        const serviceId = (inserted.identifiers[0] as { id: string }).id;
        const gift: GiftOutcome = await this.gifts.grantFirstServiceIfEligible(
          manager,
          userId,
        );
        if (gift.granted) {
          await this.notifications.notify(manager, {
            userId, type: 'FIRST_SERVICE_POINTS', data: { serviceId, points: gift.points },
          });
        }
        return { serviceId, user, gift };
      },
    );

    if (gift.granted) void this.mail.sendFirstServicePoints(user, gift.points);
    const service = await this.loadWithRelations(serviceId);
    return {
      ...toService(service),
      giftPoints: gift.granted ? gift.points : 0,
    };
  }

  /** PATCH /services/{id} (SRV-04, SRV-05, SRV-R1, SRV-R5). */
  async update(
    userId: string,
    serviceId: string,
    input: UpdateServiceInput,
  ): Promise<ServiceResponse> {
    const config = await this.pricing.config();
    await this.dataSource.transaction(async (manager) => {
      const service = await this.lockOwnService(manager, serviceId, userId);
      if (service.status === 'ARCHIVED') {
        throw new AppException(
          HttpStatus.CONFLICT,
          'INVALID_STATE_TRANSITION',
          'An archived service cannot be edited',
        );
      }
      this.assertFieldsFitType(service.type, input);

      const categoryChanged =
        input.categoryId !== undefined &&
        input.categoryId !== service.categoryId;
      const category = categoryChanged
        ? await this.activeCategory(input.categoryId!)
        : await this.currentCategory(service.categoryId);

      const changes: Partial<Service> = {};
      if (input.title !== undefined) changes.title = input.title;
      if (input.description !== undefined)
        changes.description = input.description;
      if (input.mode !== undefined) changes.mode = input.mode;
      if (input.deliveryDays !== undefined)
        changes.deliveryDays = input.deliveryDays;
      if (categoryChanged) changes.categoryId = category.id;

      Object.assign(
        changes,
        await this.otherCategoryChanges(manager, service, category, input),
      );

      if (PRICING_FIELDS.some((field) => input[field] !== undefined)) {
        const fields: PricedFields = {
          type: service.type,
          durationMinutes: input.durationMinutes ?? service.durationMinutes,
          level: input.level ?? service.level,
          complexity: input.complexity ?? service.complexity,
        };
        const price = input.pricePoints ?? service.pricePoints;
        changes.suggestedPoints = this.checkPrice(
          category,
          fields,
          price,
          config,
        );
        changes.pricePoints = price;
        changes.durationMinutes = fields.durationMinutes;
        changes.level = fields.level;
        changes.complexity = fields.complexity;
      }

      if (Object.keys(changes).length > 0) {
        await manager.update(Service, { id: serviceId }, changes);
      }
    });
    return toService(await this.loadWithRelations(serviceId));
  }

  /** PATCH /services/{id}/status (SRV-06, SRV-08, SRV-R4). */
  async changeStatus(
    userId: string,
    serviceId: string,
    status: ServiceStatus,
  ): Promise<ServiceResponse> {
    await this.dataSource.transaction(async (manager) => {
      const service = await this.lockOwnService(manager, serviceId, userId);
      if (!ALLOWED_STATUS_CHANGES[service.status].includes(status)) {
        throw new AppException(
          HttpStatus.CONFLICT,
          'INVALID_STATE_TRANSITION',
          `A ${service.status} service cannot become ${status}`,
        );
      }
      if (status === 'ACTIVE') {
        // Same lock as create: a re-activation and a create can't both take the last place.
        await this.lockUser(manager, userId);
        await this.assertBelowActiveLimit(manager, userId);
      }
      await manager.update(
        Service,
        { id: serviceId },
        status === 'ARCHIVED' ? { status, archivedBy: userId } : { status },
      );
    });
    return toService(await this.loadWithRelations(serviceId));
  }

  /**
   * GET /services/{id}: any status (old bookings link to it, SRV-07), but a
   * suspended provider's services are hidden (SRV-11).
   */
  async getPublic(serviceId: string): Promise<ServiceResponse> {
    if (!z.uuid().safeParse(serviceId).success) throw notFound();
    const service = await this.findWithRelations(serviceId);
    if (!service || service.provider.status !== 'ACTIVE') throw notFound();
    return toService(service);
  }

  /**
   * The service with its provider, whatever its status, for bookings: they
   * decide which error a missing or unavailable service is (9.3 #1).
   */
  findForBooking(
    serviceId: string,
  ): Promise<(Service & Required<Pick<Service, 'provider'>>) | null> {
    return this.dataSource.getRepository(Service).findOne({
      where: { id: serviceId },
      relations: { provider: true },
    }) as Promise<(Service & Required<Pick<Service, 'provider'>>) | null>;
  }

  /** +1 completed booking (SRV-09), in the caller's transaction. */
  async incrementCompleted(
    manager: EntityManager,
    serviceId: string,
  ): Promise<void> {
    await manager.increment(Service, { id: serviceId }, 'completedCount', 1);
  }

  /** The service rating from its receivers' visible reviews (SRV-09, REV-05), in the caller's transaction. */
  async updateRating(
    manager: EntityManager,
    serviceId: string,
    ratingAvg: number,
    ratingCount: number,
  ): Promise<void> {
    await manager.update(
      Service,
      { id: serviceId },
      { ratingAvg, ratingCount },
    );
  }

  /** GET /me/services: every status, newest first. */
  async listMine(
    userId: string,
    query: MyServicesQuery,
  ): Promise<Page<ServiceResponse>> {
    const [rows, total] = await this.dataSource
      .getRepository(Service)
      .findAndCount({
        where: {
          providerId: userId,
          ...(query.status ? { status: query.status } : {}),
        },
        relations: { provider: true, category: true },
        order: { createdAt: 'DESC', id: 'DESC' },
        ...skipTake(query),
      });
    return pageOf(
      (rows as ServiceWithRelations[]).map(toService),
      total,
      query,
    );
  }

  /**
   * GET /users/{id}: a member's ACTIVE services as cards, newest first. The member can have only
   * a limited number of active services (SRV-R3), so the list needs no paging.
   */
  async listActiveCardsOfProvider(providerId: string): Promise<ServiceCardResponse[]> {
    const rows = await this.dataSource.getRepository(Service).find({
      where: { providerId, status: 'ACTIVE' },
      relations: { provider: true, category: true },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    return (rows as ServiceWithRelations[]).map(toServiceCard);
  }

  // --- rules ---------------------------------------------------------------

  /** SRV-R1, SRV-R2: the price must be inside the allowed range (3.4). Returns the suggested price. */
  private checkPrice(
    category: Category,
    fields: PricedFields,
    price: number,
    config: PricingConfig,
  ): number {
    const input: PricingInput =
      fields.type === 'SESSION'
        ? {
          type: 'SESSION',
          durationMinutes: fields.durationMinutes!,
          level: fields.level!,
        }
        : { type: 'DELIVERABLE', complexity: fields.complexity! };
    // calculate() also refuses a session length that isn't in the setting (400).
    const quote = this.pricing.calculate(category, input, config);
    if (!isPriceAllowed(price, quote)) {
      throw new AppException(
        422,
        'PRICE_OUT_OF_RANGE',
        'The price is outside the allowed range',
        [
          {
            field: 'pricePoints',
            message: `Must be between ${quote.minAllowed} and ${quote.maxAllowed}`,
          },
        ],
      );
    }
    return quote.suggested;
  }

  /**
   * Dashboard `activeServices` (ADM-01): what members can find and book.
   * ACTIVE services of ACTIVE providers in active categories (8.2, SRV-11, CAT-06).
   */
  async countListed(): Promise<number> {
    const [row] = (await this.dataSource.query(
      `SELECT count(*)::int AS "count"
         FROM "services" s
         JOIN "users" p ON p."id" = s."provider_id"
         JOIN "categories" c ON c."id" = s."category_id"
        WHERE s."status" = 'ACTIVE' AND p."status" = 'ACTIVE' AND c."is_active"`,
    )) as Array<{ count: number }>;
    return row.count;
  }

  /** How many ACTIVE services the member has (admin member details). */
  countActive(userId: string): Promise<number> {
    return this.dataSource
      .getRepository(Service)
      .countBy({ providerId: userId, status: 'ACTIVE' });
  }

  /** SRV-10, SRV-R4. Call with the member's row locked. */
  private async assertBelowActiveLimit(
    manager: EntityManager,
    userId: string,
  ): Promise<void> {
    const limit = await this.settings.getNumber(
      MAX_ACTIVE_SERVICES_SETTING,
      manager,
    );
    const active = await manager
      .getRepository(Service)
      .countBy({ providerId: userId, status: 'ACTIVE' });
    if (active >= limit) {
      throw new AppException(
        422,
        'LIMIT_REACHED',
        `You can have at most ${limit} active services`,
      );
    }
  }

  /** "Other" needs a custom name, other categories refuse one (7.2). Returns the tidied name or null. */
  private customNameFor(
    category: Category,
    customName: string | undefined,
  ): string | null {
    if (category.isOther) {
      if (customName === undefined) {
        throw validationError(
          'customCategoryName',
          'Required for the "Other" category',
        );
      }
      return tidyName(customName);
    }
    if (customName !== undefined) {
      throw validationError(
        'customCategoryName',
        'Only allowed for the "Other" category',
      );
    }
    return null;
  }

  /**
   * The custom name and suggestion columns after an edit (CAT-04). A new name
   * (or a move into "Other") counts towards its suggestion; a move out of
   * "Other" clears both columns.
   */
  private async otherCategoryChanges(
    manager: EntityManager,
    service: Service,
    category: Category,
    input: UpdateServiceInput,
  ): Promise<Partial<Service>> {
    if (!category.isOther) {
      if (input.customCategoryName !== undefined) {
        throw validationError(
          'customCategoryName',
          'Only allowed for the "Other" category',
        );
      }
      return service.customCategoryName === null
        ? {}
        : { customCategoryName: null, suggestionId: null };
    }

    const wasOther = service.customCategoryName !== null;
    if (input.customCategoryName === undefined) {
      if (wasOther) return {};
      throw validationError(
        'customCategoryName',
        'Required for the "Other" category',
      );
    }
    const name = tidyName(input.customCategoryName);
    if (
      wasOther &&
      normalizeName(name) === normalizeName(service.customCategoryName!)
    ) {
      // Same suggestion: only the spelling shown may change.
      return { customCategoryName: name };
    }
    return {
      customCategoryName: name,
      suggestionId: await this.suggestions.recordUse(manager, name),
    };
  }

  /** SRV-05: an edit may only send the fields of the service's own type. */
  private assertFieldsFitType(
    type: ServiceType,
    input: UpdateServiceInput,
  ): void {
    const foreign = type === 'SESSION' ? DELIVERABLE_ONLY : SESSION_ONLY;
    const sent = foreign.filter((field) => input[field] !== undefined);
    if (sent.length > 0) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        'Some fields are invalid',
        sent.map((field) => ({
          field,
          message: `Must be empty for a ${type} service`,
        })),
      );
    }
  }

  // --- loading -------------------------------------------------------------

  private async activeCategory(categoryId: string): Promise<Category> {
    const category = await this.categories.findActiveById(categoryId);
    if (!category) {
      throw validationError('categoryId', 'Must be an active category');
    }
    return category;
  }

  /** The service's current category, even if the admin deactivated it since. */
  private async currentCategory(categoryId: string): Promise<Category> {
    const category = await this.categories.findById(categoryId);
    if (!category) throw new Error(`Category ${categoryId} is missing`);
    return category;
  }

  private async lockUser(
    manager: EntityManager,
    userId: string,
  ): Promise<User> {
    const user = await manager.getRepository(User).findOne({
      where: { id: userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!user) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        'Login required',
      );
    }
    return user;
  }

  /** 404 when it doesn't exist, 403 when it isn't the caller's (services are public, so nothing leaks). */
  private async lockOwnService(
    manager: EntityManager,
    serviceId: string,
    userId: string,
  ): Promise<Service> {
    const service = await manager.getRepository(Service).findOne({
      where: { id: serviceId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!service) throw notFound();
    if (service.providerId !== userId) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'FORBIDDEN',
        'You are not allowed to do this',
      );
    }
    return service;
  }

  private findWithRelations(
    serviceId: string,
  ): Promise<ServiceWithRelations | null> {
    return this.dataSource.getRepository(Service).findOne({
      where: { id: serviceId },
      relations: { provider: true, category: true },
    }) as Promise<ServiceWithRelations | null>;
  }

  private async loadWithRelations(
    serviceId: string,
  ): Promise<ServiceWithRelations> {
    const service = await this.findWithRelations(serviceId);
    if (!service) throw notFound();
    return service;
  }
}

function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Not found');
}

function validationError(field: string, message: string): AppException {
  return new AppException(
    HttpStatus.BAD_REQUEST,
    'VALIDATION_ERROR',
    'Some fields are invalid',
    [{ field, message }],
  );
}
