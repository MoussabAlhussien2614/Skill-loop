import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { z } from 'zod';
import { changedFields } from '../admin-actions/admin-actions.constants.js';
import { AdminActionsService } from '../admin-actions/admin-actions.service.js';
import { AppException } from '../common/app.exception.js';
import { PointPackage } from './point-package.entity.js';
import {
  toAdminPointPackageResponse,
  toPointPackageResponse,
  type AdminPointPackageResponse,
  type PointPackageResponse,
} from './payments.responses.js';
import type {
  CreatePointPackageInput,
  UpdatePointPackageInput,
} from './payments.schemas.js';

const DISPLAY_ORDER = { sortOrder: 'ASC', createdAt: 'ASC' } as const;

/** Points packages (SRS 12.7.2, PAY-01, PAY-15). */
@Injectable()
export class PointPackagesService {
  constructor(
    @InjectRepository(PointPackage)
    private readonly packages: Repository<PointPackage>,
    private readonly adminActions: AdminActionsService,
  ) {}

  /** GET /point-packages: active packages in display order (public). */
  async listActive(): Promise<PointPackageResponse[]> {
    const rows = await this.packages.find({
      where: { isActive: true },
      order: DISPLAY_ORDER,
    });
    return rows.map(toPointPackageResponse);
  }

  /** The active package, or 422 PACKAGE_NOT_AVAILABLE. */
  async findAvailable(id: string): Promise<PointPackage> {
    const pkg = await this.packages.findOneBy({ id, isActive: true });
    if (!pkg) {
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'PACKAGE_NOT_AVAILABLE',
        'This points package is not available',
      );
    }
    return pkg;
  }

  /** GET /admin/point-packages: all packages, inactive included. */
  async adminList(): Promise<AdminPointPackageResponse[]> {
    const rows = await this.packages.find({ order: DISPLAY_ORDER });
    return rows.map(toAdminPointPackageResponse);
  }

  /**
   * POST /admin/point-packages. A taken code is 409 ALREADY_EXISTS (unique
   * index, mapped by the error filter). Logged in admin_actions (ADM-11).
   */
  async create(
    adminId: string,
    input: CreatePointPackageInput,
  ): Promise<AdminPointPackageResponse> {
    const saved = await this.packages.manager.transaction(async (manager) => {
      const repo = manager.getRepository(PointPackage);
      const pkg = await repo.save(repo.create(input));
      await this.adminActions.log(manager, {
        adminId,
        action: 'POINT_PACKAGE_CREATED',
        targetType: 'point_package',
        targetId: pkg.id,
        details: { values: input },
      });
      return pkg;
    });
    return toAdminPointPackageResponse(saved);
  }

  /**
   * PATCH /admin/point-packages/{id}. Past payments keep their own snapshot.
   * Logs only the fields that changed.
   */
  async update(
    adminId: string,
    id: string,
    input: UpdatePointPackageInput,
  ): Promise<AdminPointPackageResponse> {
    if (!z.uuid().safeParse(id).success) throw notFound();
    await this.packages.manager.transaction(async (manager) => {
      const current = await manager.getRepository(PointPackage).findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!current) throw notFound();
      const changes = changedFields(
        current as unknown as Record<string, unknown>,
        input,
      );
      if (Object.keys(changes).length === 0) return;
      await manager.update(PointPackage, { id }, input);
      await this.adminActions.log(manager, {
        adminId,
        action: 'POINT_PACKAGE_UPDATED',
        targetType: 'point_package',
        targetId: id,
        details: { changes },
      });
    });
    const pkg = await this.packages.findOneBy({ id });
    if (!pkg) throw notFound();
    return toAdminPointPackageResponse(pkg);
  }
}

function notFound(): AppException {
  return new AppException(
    HttpStatus.NOT_FOUND,
    'NOT_FOUND',
    'Points package not found',
  );
}
