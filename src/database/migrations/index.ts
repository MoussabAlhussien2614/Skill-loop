import type { MigrationInterface } from 'typeorm';
import { CreateAuthTables1795865297371 } from './1795865297371-CreateAuthTables.js';

/**
 * Every migration, oldest first. After `npm run migration:generate`, import
 * the new class here (index.spec.ts fails if one is missing or out of order).
 */
export const migrations: Array<new () => MigrationInterface> = [
  CreateAuthTables1795865297371,
];
