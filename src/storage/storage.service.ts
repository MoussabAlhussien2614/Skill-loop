/** A file to save: the bytes and their checked content type. */
export interface StoredFileInput {
  buffer: Buffer;
  contentType: string;
}

/**
 * Where uploaded files live (NFR-04): outside the code, under random names,
 * reachable only through short-lived signed links. One implementation per
 * place, chosen in StorageModule, like the payment gateway: LocalStorageService
 * now, an S3 class later. Disputes use it for evidence; profile photos can too.
 */
export abstract class StorageService {
  /** Saves the bytes under a new random key inside `folder` and returns the key. */
  abstract save(folder: string, file: StoredFileInput): Promise<string>;

  /** Deletes the files; keys that don't exist are ignored. */
  abstract delete(keys: readonly string[]): Promise<void>;

  /** A link to the file that works for `ttlSeconds` (15 minutes by default). */
  abstract signedUrl(key: string, ttlSeconds?: number): string;

  /** A permanent link to a file in a public folder. Throws for a private one. */
  abstract publicUrl(key: string): string;

  /** The key at the end of a link made by `publicUrl`, whatever host it had, or null. */
  abstract keyFromPublicUrl(url: string): string | null;
}

/** How long a signed link works unless the caller asks otherwise. */
export const DEFAULT_LINK_TTL_SECONDS = 15 * 60;

/**
 * Folders anyone may read without a signed link. Keep this to data the SRS makes public
 * (profile photos, PROF-06); everything else stays private (NFR-04).
 */
export const PUBLIC_FOLDERS: readonly string[] = ['avatars'];
