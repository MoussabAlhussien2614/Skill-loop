import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Setting } from './setting.entity.js';

@Injectable()
export class SettingsService {
  constructor(@InjectRepository(Setting) private readonly settings: Repository<Setting>) {}

  /** A missing or non-numeric setting is a configuration bug, so it fails loudly (500). */
  async getNumber(key: string, manager?: EntityManager): Promise<number> {
    const repo = manager ? manager.getRepository(Setting) : this.settings;
    const row = await repo.findOneBy({ key });
    if (typeof row?.value !== 'number') {
      throw new Error(`Setting "${key}" is missing or is not a number`);
    }
    return row.value;
  }
}