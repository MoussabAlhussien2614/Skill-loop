import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { CONTENT_TYPE_BY_EXTENSION, type ImageType } from './image-type.js';
import {
  DEFAULT_LINK_TTL_SECONDS,
  PUBLIC_FOLDERS,
  StorageService,
  type StoredFileInput,
} from './storage.service.js';

export interface LocalStorageOptions {
  /** Absolute path of the private folder. */
  root: string;
  /** HMAC key for the links (at least 32 characters). */
  signingKey: string;
  /** This API's public base URL, e.g. http://localhost:3000. */
  apiUrl: string;
}

/** A folder name: lowercase letters, digits and dashes (we choose them, e.g. "disputes"). */
const FOLDER = /^[a-z0-9-]{1,40}$/;
/**
 * The only key shape this service ever creates: `<folder>/<uuid>.<ext>`. Any
 * other key (with `..`, slashes, other names) is refused before touching the
 * file system, so a request can never reach outside the root.
 */
const KEY =
  /^([a-z0-9-]{1,40})\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(jpg|png|webp)$/;

const EXTENSION_BY_CONTENT_TYPE: Record<string, ImageType['extension']> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** Why a link was refused (the files route answers 403 for both). */
export type LinkCheck = 'ok' | 'invalid' | 'expired';

/**
 * Files on the server's disk, in a private folder (development and small
 * deployments; S3 later is another StorageService). Links are
 * `<apiUrl>/api/v1/files/<key>?expires=<unix seconds>&signature=<hmac>`,
 * checked by FilesController.
 */
export class LocalStorageService extends StorageService {
  constructor(private readonly options: LocalStorageOptions) {
    super();
    if (options.signingKey.length < 32) {
      throw new Error('The storage signing key must be at least 32 characters');
    }
  }

  async save(folder: string, file: StoredFileInput): Promise<string> {
    if (!FOLDER.test(folder))
      throw new Error(`Invalid storage folder "${folder}"`);
    const extension = EXTENSION_BY_CONTENT_TYPE[file.contentType];
    if (!extension)
      throw new Error(`Unsupported content type "${file.contentType}"`);

    const key = `${folder}/${randomUUID()}.${extension}`;
    const path = this.pathOf(key)!;
    await mkdir(dirname(path), { recursive: true });
    // `wx`: never overwrite (a random name colliding would be a bug, not a replace).
    await writeFile(path, file.buffer, { flag: 'wx' });
    return key;
  }

  async delete(keys: readonly string[]): Promise<void> {
    await Promise.all(
      keys.map(async (key) => {
        const path = this.pathOf(key);
        if (path) await rm(path, { force: true });
      }),
    );
  }

  signedUrl(key: string, ttlSeconds = DEFAULT_LINK_TTL_SECONDS): string {
    if (!KEY.test(key)) throw new Error(`Invalid storage key "${key}"`);
    const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
    const signature = this.sign(key, expires);
    return `${this.options.apiUrl.replace(/\/$/, '')}/api/v1/files/${key}?expires=${expires}&signature=${signature}`;
  }

  /**
   * Checks a link's signature (constant time) and expiry. `now` is for tests.
   * The signature covers the key and the expiry, so neither can be changed.
   */
  checkLink(
    key: string,
    expires: string | undefined,
    signature: string | undefined,
    now: Date = new Date(),
  ): LinkCheck {
    if (
      !KEY.test(key) ||
      !expires ||
      !signature ||
      !/^\d{1,12}$/.test(expires)
    ) {
      return 'invalid';
    }
    const expected = Buffer.from(this.sign(key, Number(expires)));
    const given = Buffer.from(signature);
    // timingSafeEqual needs equal lengths; a length mismatch is simply invalid.
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      return 'invalid';
    }
    return Number(expires) * 1000 > now.getTime() ? 'ok' : 'expired';
  }

  /**
   * The absolute path of a key, or null when the key isn't one this service
   * creates. Double-checked: the key shape, then that the resolved path stays
   * inside the root.
   */
  pathOf(key: string): string | null {
    if (!KEY.test(key)) return null;
    const root = resolve(this.options.root);
    const path = resolve(root, key);
    return path.startsWith(root + sep) ? path : null;
  }

  /** The content type stored with the file (its extension came from the checked bytes). */
  contentTypeOf(key: string): ImageType['contentType'] | null {
    const match = KEY.exec(key);
    return match
      ? CONTENT_TYPE_BY_EXTENSION[match[3] as ImageType['extension']]
      : null;
  }

  /** Creates the root folder (called once at startup). */
  async ensureRoot(): Promise<void> {
    await mkdir(resolve(this.options.root), { recursive: true });
  }

  private sign(key: string, expires: number): string {
    return createHmac('sha256', this.options.signingKey)
      .update(`${key}\n${expires}`)
      .digest('base64url');
  }

  isPublic(key: string): boolean {
    const match = KEY.exec(key);
    return match !== null && PUBLIC_FOLDERS.includes(match[1]);
  }

  publicUrl(key: string): string {
    if (!this.isPublic(key)) throw new Error(`Key "${key}" is not in a public folder`);
    return `${this.options.apiUrl.replace(/\/$/, '')}/api/v1/files/${key}`;
  }

  keyFromPublicUrl(url: string): string | null {
    const match = /\/api\/v1\/files\/([a-z0-9-]+\/[0-9a-f-]{36}\.[a-z]+)$/.exec(url.split('?')[0]);
    return match && this.isPublic(match[1]) ? match[1] : null;
  }
}
