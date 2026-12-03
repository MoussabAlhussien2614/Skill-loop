import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AdminAction } from './admin-action.entity.js';
import type {
  AdminActionName,
  AdminActionTarget,
} from './admin-actions.constants.js';

export interface AdminActionEntry {
  adminId: string;
  action: AdminActionName;
  targetType: AdminActionTarget;
  targetId: string | null;
  details?: Record<string, unknown>;
}

/**
 * The admin actions log (ADM-11). Every admin write calls `log` inside its
 * own transaction, so the change and its log row are saved together or not
 * at all. Write-only: the contract has no route to read it yet.
 */
@Injectable()
export class AdminActionsService {
  async log(manager: EntityManager, entry: AdminActionEntry): Promise<void> {
    if (!manager.queryRunner?.isTransactionActive) {
      throw new Error(
        'AdminActionsService.log must run inside the database transaction of the change (ADM-11)',
      );
    }
    await manager.save(
      manager.create(AdminAction, {
        adminId: entry.adminId,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        details: entry.details ?? {},
      }),
    );
  }
}
