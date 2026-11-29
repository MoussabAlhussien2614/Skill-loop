import type { MigrationInterface } from 'typeorm';
import { CreateAuthTables1795865297371 } from './1795865297371-CreateAuthTables.js';
import { CreateCategories1795870517083 } from './1795870517083-CreateCategories.js';
import { SeedCategories1795870600000 } from './1795870600000-SeedCategories.js';
import { GiftGrants1795976000000 } from './1795976000000-GiftGrants.js';
import { VerificationRequests1795976193471 } from './1795976193471-VerificationRequests.js';
import { Payments1795976436563 } from './1795976436563-Payments.js';

/**
 * Every migration, oldest first. After `npm run migration:generate`, import
 * the new class here (index.spec.ts fails if one is missing or out of order).
 */
export const migrations: Array<new () => MigrationInterface> = [
  CreateAuthTables1795865297371,
  CreateCategories1795870517083,
  SeedCategories1795870600000,
  GiftGrants1795976000000,
  VerificationRequests1795976193471,
  Payments1795976436563,
];
