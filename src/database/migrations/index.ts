import type { MigrationInterface } from 'typeorm';
import { CreateAuthTables1795865297371 } from './1795865297371-CreateAuthTables.js';
import { CreateCategories1795870517083 } from './1795870517083-CreateCategories.js';
import { SeedCategories1795870600000 } from './1795870600000-SeedCategories.js';

/**
 * Every migration, oldest first. After `npm run migration:generate`, import
 * the new class here (index.spec.ts fails if one is missing or out of order).
 */
export const migrations: Array<new () => MigrationInterface> = [
  CreateAuthTables1795865297371,
  CreateCategories1795870517083,
  SeedCategories1795870600000,
];
