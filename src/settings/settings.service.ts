import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Setting } from './setting.entity.js';

@Injectable()
export class SettingsService {
  constructor(
    @InjectRepository(Setting) private readonly settings: Repository<Setting>,
  ) {}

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
