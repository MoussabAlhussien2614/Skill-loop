import type { MigrationInterface } from 'typeorm';
import { CreateAuthTables1795865297371 } from './1795865297371-CreateAuthTables.js';
import { CreateCategories1795870517083 } from './1795870517083-CreateCategories.js';
import { SeedCategories1795870600000 } from './1795870600000-SeedCategories.js';
import { GiftGrantsSync1795979335650 } from './1795979335650-SyncSpecV13.js';
import { AddSettings1795983666606 } from './1795983666606-AddSettings.js';
import { PricingUpdate1796028427338 } from './1796028427338-PricingUpdate.js';
import { WalletTypesFix1796030600000 } from './1796030600000-WalletTypesFix.js';
import { VerificationRequests1796030680398 } from './1796030680398-VerificationRequests.js';
import { Payments1796030681398 } from './1796030681398-Payments.js';
import { Services1796039017000 } from './1796039017000-Services.js';
import { Bookings1796042927700 } from './1796042927700-Bookings.js';
import { Disputes1796047597595 } from './1796047597595-Disputes.js';
import { Reviews1796055742707 } from './1796055742707-Reviews.js';
import { MatchingSettings1796068394800 } from './1796068394800-MatchingSettings.js';
import { CategoriesFigma1796117538053 } from './1796117538053-CategoriesFigma.js';
import { AdminCatalog1796142285554 } from './1796142285554-AdminCatalog.js';
import { ProfileTables1796149097030 } from './1796149097030-ProfileTables.js';
import { DropSkillsPerKindSetting1796226836900 } from './1796226836900-DropSkillsPerKindSetting.js';
import { PackageCatalogDesign1796295176670 } from './1796295176670-PackageCatalogDesign.js';
import { Notifications1796461200000 } from './1796461200000-Notifications.js';

/**
 * Every migration, oldest first. After `npm run migration:generate`, import
 * the new class here (index.spec.ts fails if one is missing or out of order).
 */
export const migrations: Array<new () => MigrationInterface> = [
  CreateAuthTables1795865297371,
  CreateCategories1795870517083,
  SeedCategories1795870600000,
  GiftGrantsSync1795979335650,
  AddSettings1795983666606,
  PricingUpdate1796028427338,
  WalletTypesFix1796030600000,
  VerificationRequests1796030680398,
  Payments1796030681398,
  Services1796039017000,
  Bookings1796042927700,
  Disputes1796047597595,
  Reviews1796055742707,
  MatchingSettings1796068394800,
  CategoriesFigma1796117538053,
  AdminCatalog1796142285554,
  ProfileTables1796149097030,
  DropSkillsPerKindSetting1796226836900,
  PackageCatalogDesign1796295176670,
  Notifications1796461200000,
];
