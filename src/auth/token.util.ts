import { createHash, randomBytes } from 'node:crypto';

/** A random token like "rt_Zk3...": the raw value goes to the client, only its hash is stored (AUTH-R2). */
export function generateToken(prefix: string): string {
  return prefix + randomBytes(32).toString('base64url');
}

export function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex'); // 64 chars, matches token_hash
}
