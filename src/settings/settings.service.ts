import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { changedFields } from '../admin-actions/admin-actions.constants.js';
import { AdminActionsService } from '../admin-actions/admin-actions.service.js';
import { Setting } from './setting.entity.js';
import {
  SETTING_KEYS,
  settingsSchema,
  type SettingsResponse,
  type SettingsUpdateInput,
} from './settings.schemas.js';

@Injectable()
export class SettingsService {
  constructor(
    @InjectRepository(Setting) private readonly settings: Repository<Setting>,
    private readonly adminActions: AdminActionsService,
  ) {}

  /**
   * GET /admin/settings (ADM-10): every SRS 18 key. A missing or wrongly
   * typed row is a configuration bug, so it fails loudly (500).
   */
  async getAll(): Promise<SettingsResponse> {
    const rows = await this.settings.find();
    const stored = new Map(rows.map((row) => [row.key, row.value]));
    const result = settingsSchema.safeParse(
      Object.fromEntries(SETTING_KEYS.map((key) => [key, stored.get(key)])),
    );
    if (!result.success) {
      const keys = [
        ...new Set(result.error.issues.map((i) => String(i.path[0]))),
      ];
      throw new Error(`Settings missing or invalid: ${keys.join(', ')}`);
    }
    return result.data;
  }

  /**
   * PATCH /admin/settings (ADM-10). Writes only the values that change, with
   * the admin in `updated_by`, and logs SETTINGS_UPDATED with before / after,
   * all in one transaction. Applies to new actions only: every action reads
   * its setting when it runs.
   */
  async update(
    adminId: string,
    changes: SettingsUpdateInput,
  ): Promise<SettingsResponse> {
    const keys = Object.keys(changes).filter(
      (key) => changes[key as keyof SettingsUpdateInput] !== undefined,
    );
    if (keys.length > 0) {
      await this.settings.manager.transaction(async (manager) => {
        const rows = await manager.getRepository(Setting).find({
          where: { key: In(keys) },
          lock: { mode: 'pessimistic_write' },
        });
        if (rows.length !== keys.length) {
          throw new Error(`Settings rows missing for: ${keys.join(', ')}`);
        }
        const diff = changedFields(
          Object.fromEntries(rows.map((row) => [row.key, row.value])),
          changes,
        );
        if (Object.keys(diff).length === 0) return;
        for (const row of rows) {
          if (!(row.key in diff)) continue;
          row.value = diff[row.key].after;
          row.updatedBy = adminId;
          await manager.save(row);
        }
        await this.adminActions.log(manager, {
          adminId,
          action: 'SETTINGS_UPDATED',
          targetType: 'settings',
          targetId: null,
          details: { changes: diff },
        });
      });
    }
    return this.getAll();
  }

  /** A missing or non-numeric setting is a configuration bug, so it fails loudly (500). */
  async getNumber(key: string, manager?: EntityManager): Promise<number> {
    const value = await this.read(key, manager);
    if (typeof value !== 'number') {
      throw new Error(`Setting "${key}" is missing or is not a number`);
    }
    return value;
  }

  /** A list of numbers, e.g. `services.session_durations` = [60, 120]. Fails loudly like getNumber. */
  async getNumberList(key: string, manager?: EntityManager): Promise<number[]> {
    const value = await this.read(key, manager);
    if (
      !Array.isArray(value) ||
      value.length === 0 ||
      !value.every((v) => typeof v === 'number')
    ) {
      throw new Error(
        `Setting "${key}" is missing or is not a list of numbers`,
      );
    }
    return value as number[];
  }

  /**
   * An object with a number for each expected key, e.g. `pricing.level_multiplier` =
   * { BEGINNER: 1, INTERMEDIATE: 1.25, EXPERT: 1.5 }. Fails loudly like getNumber.
   */
  async getNumberRecord<K extends string>(
    key: string,
    keys: readonly K[],
    manager?: EntityManager,
  ): Promise<Record<K, number>> {
    const value = await this.read(key, manager);
    const record = value as Record<string, unknown> | null;
    if (
      typeof record !== 'object' ||
      record === null ||
      Array.isArray(record) ||
      !keys.every((k) => typeof record[k] === 'number')
    ) {
      throw new Error(
        `Setting "${key}" is missing or lacks a number for ${keys.join(', ')}`,
      );
    }
    return Object.fromEntries(keys.map((k) => [k, record[k]])) as Record<
      K,
      number
    >;
  }

  private async read(key: string, manager?: EntityManager): Promise<unknown> {
    const repo = manager ? manager.getRepository(Setting) : this.settings;
    const row = await repo.findOneBy({ key });
    return row?.value;
  }
}
