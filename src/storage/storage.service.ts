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
}

/** How long a signed link works unless the caller asks otherwise. */
export const DEFAULT_LINK_TTL_SECONDS = 15 * 60;
