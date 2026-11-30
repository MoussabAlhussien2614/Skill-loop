import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

/** Spaces trimmed and runs of whitespace made one space, case kept: how the name is shown. */
export function tidyName(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ');
}

/** The grouping key (SRS 6.3): "Calligraphy" and " calligraphy  " are the same suggestion. */
export function normalizeName(name: string): string {
  return tidyName(name).toLowerCase();
}

/**
 * Category suggestions (SRS 6.3, CAT-04): a member who picks "Other" and
 * types a name counts towards that name's suggestion. Services use it now;
 * the partner's skills (5.3) can call the same method. The admin decisions
 * (CAT-05) are not built yet.
 */
@Injectable()
export class CategorySuggestionsService {
  /**
   * Creates the suggestion, or adds 1 to its counter when the same name was
   * already suggested, in one statement (safe under concurrent requests).
   * Runs inside the caller's transaction. Returns the suggestion id.
   */
  async recordUse(manager: EntityManager, name: string): Promise<string> {
    const rows = (await manager.query(
      `INSERT INTO "category_suggestions" ("name", "normalized_name")
       VALUES ($1, $2)
       ON CONFLICT ("normalized_name")
       DO UPDATE SET "request_count" = "category_suggestions"."request_count" + 1,
                     "updated_at" = now()
       RETURNING "id"`,
      [tidyName(name), normalizeName(name)],
    )) as Array<{ id: string }>;
    return rows[0].id;
  }
}
