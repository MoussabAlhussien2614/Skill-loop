import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { z } from 'zod';
import { AdminActionsService } from '../admin-actions/admin-actions.service.js';
import { AppException } from '../common/app.exception.js';
import { pageOf, type Page } from '../common/pagination.js';
import { Service } from './service.entity.js';
import { escapeLike } from './services-search.service.js';
import {
  toService,
  type ServiceResponse,
  type ServiceWithRelations,
} from './services.responses.js';
import type {
  AdminServicesQuery,
  ArchiveServiceInput,
} from './services.schemas.js';

/**
 * Services in the admin panel (SRS 14, ADM-07), and the service side of a
 * category suggestion decision (CAT-05). Writes are logged in
 * `admin_actions` in the same transaction.
 */
@Injectable()
export class AdminServicesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly adminActions: AdminActionsService,
  ) {}

  /**
   * GET /admin/services: every status, suspended providers and inactive
   * categories included (the admin sees everything). Newest first.
   */
  async list(query: AdminServicesQuery): Promise<Page<ServiceResponse>> {
    const qb = this.dataSource
      .getRepository(Service)
      .createQueryBuilder('service')
      .innerJoinAndSelect('service.provider', 'provider')
      .innerJoinAndSelect('service.category', 'category');
    if (query.q) {
      qb.andWhere(
        `(service.title ILIKE :q ESCAPE '\\' OR service.description ILIKE :q ESCAPE '\\')`,
        { q: `%${escapeLike(query.q)}%` },
      );
    }
    if (query.status)
      qb.andWhere('service.status = :status', { status: query.status });
    if (query.categoryId)
      qb.andWhere('service.categoryId = :categoryId', {
        categoryId: query.categoryId,
      });
    if (query.providerId)
      qb.andWhere('service.providerId = :providerId', {
        providerId: query.providerId,
      });

    // Only many-to-one joins, so one row per service: plain OFFSET / LIMIT is exact.
    const [rows, total] = await qb
      .orderBy('service.createdAt', 'DESC')
      .addOrderBy('service.id', 'DESC')
      .offset((query.page - 1) * query.pageSize)
      .limit(query.pageSize)
      .getManyAndCount();
    return pageOf(
      (rows as ServiceWithRelations[]).map(toService),
      total,
      query,
    );
  }

  /**
   * POST /admin/services/{id}/archive. Final (7.3); existing bookings
   * continue. An ARCHIVED service is 409 INVALID_STATE_TRANSITION.
   */
  async archive(
    adminId: string,
    serviceId: string,
    input: ArchiveServiceInput,
  ): Promise<ServiceResponse> {
    if (!z.uuid().safeParse(serviceId).success) throw notFound();
    await this.dataSource.transaction(async (manager) => {
      const service = await manager.getRepository(Service).findOne({
        where: { id: serviceId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!service) throw notFound();
      if (service.status === 'ARCHIVED') {
        throw new AppException(
          HttpStatus.CONFLICT,
          'INVALID_STATE_TRANSITION',
          'This service is already archived',
        );
      }
      await manager.update(
        Service,
        { id: serviceId },
        {
          status: 'ARCHIVED',
          archivedReason: input.reason,
          archivedBy: adminId,
        },
      );
      await this.adminActions.log(manager, {
        adminId,
        action: 'SERVICE_ARCHIVED',
        targetType: 'service',
        targetId: serviceId,
        details: { reason: input.reason, fromStatus: service.status },
      });
    });
    const service = (await this.dataSource.getRepository(Service).findOne({
      where: { id: serviceId },
      relations: { provider: true, category: true },
    })) as ServiceWithRelations;
    return toService(service);
  }

  /**
   * CAT-05: moves every service of a suggestion out of "Other" into the
   * category, and clears the custom name (the two go together, CHECK
   * `chk_services_other`). Prices are kept (SRS 6.3). Runs in the caller's
   * transaction; returns the moved services and their providers.
   */
  async moveFromSuggestion(
    manager: EntityManager,
    suggestionId: string,
    categoryId: string,
  ): Promise<Array<{ id: string; providerId: string }>> {
    const result = await manager
      .createQueryBuilder()
      .update(Service)
      .set({ categoryId, customCategoryName: null, suggestionId: null })
      .where('"suggestion_id" = :suggestionId', { suggestionId })
      // A string, not an array: TypeORM silently drops array items that aren't entity properties.
      .returning('"id", "provider_id"')
      .execute();
    return (result.raw as Array<{ id: string; provider_id: string }>).map(
      (row) => ({ id: row.id, providerId: row.provider_id }),
    );
  }
}

function notFound(): AppException {
  return new AppException(
    HttpStatus.NOT_FOUND,
    'NOT_FOUND',
    'Service not found',
  );
}
