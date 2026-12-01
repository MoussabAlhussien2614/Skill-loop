import type { INestApplication } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { AuthTokensService } from '../../src/auth/auth-tokens.service.js';
import type { User } from '../../src/users/user.entity.js';

export type Auth = { Authorization: string };

/** A bearer header for this user, without going through login. */
export async function signIn(
  app: INestApplication,
  user: Pick<User, 'id'>,
): Promise<Auth> {
  const { accessToken } = await app.get(AuthTokensService).issueAccess(user.id);
  return { Authorization: `Bearer ${accessToken}` };
}

export interface LoggedAction {
  admin_id: string;
  action: string;
  target_type: string;
  target_id: string | null;
  details: Record<string, unknown>;
}

/** Every `admin_actions` row (ADM-11), oldest first. */
export function adminActions(dataSource: DataSource): Promise<LoggedAction[]> {
  return dataSource.query(
    `SELECT "admin_id", "action", "target_type", "target_id", "details"
       FROM "admin_actions" ORDER BY "created_at", "id"`,
  );
}
