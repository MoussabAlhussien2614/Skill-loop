/** SRS 8.3 matching: the matching.balanced_percent setting (SRS 18). No schema change. */
import { MigrationInterface, QueryRunner } from 'typeorm';

export class MatchingSettings1796068394800 implements MigrationInterface {
  name = 'MatchingSettings1796068394800';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO "settings" ("key", "value", "description") VALUES
       ('matching.balanced_percent', '20', 'A perfect swap is balanced when the two prices differ by at most this percent of the higher one (SRCH-06)')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "settings" WHERE "key" = 'matching.balanced_percent'`,
    );
  }
}
