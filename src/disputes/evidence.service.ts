import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../common/app.exception.js';
import { SettingsService } from '../settings/settings.service.js';
import { detectImageType, type ImageType } from '../storage/image-type.js';
import { StorageService } from '../storage/storage.service.js';
import { DISPUTE_SETTINGS, EVIDENCE_FOLDER } from './disputes.constants.js';
import type { UploadedImage } from './evidence-files.interceptor.js';

/** Images whose bytes were checked, ready to save. */
export interface CheckedImage {
  buffer: Buffer;
  type: ImageType;
}

/**
 * Dispute evidence (DISP-02, DISP-04, NFR-04): checks the images, saves them
 * to the private storage, and turns stored keys into short-lived links.
 */
@Injectable()
export class EvidenceService {
  constructor(
    private readonly storage: StorageService,
    private readonly settings: SettingsService,
  ) {}

  /**
   * Checks count, size and type (from the bytes) against the settings. Nothing
   * is written: call `save` only once the request is known to be allowed.
   */
  async check(files: readonly UploadedImage[]): Promise<CheckedImage[]> {
    const [maxImages, maxImageMb] = await Promise.all([
      this.settings.getNumber(DISPUTE_SETTINGS.maxImages),
      this.settings.getNumber(DISPUTE_SETTINGS.maxImageMb),
    ]);
    if (files.length > maxImages) {
      throw imagesError(`At most ${maxImages} images`);
    }
    return files.map((file) => {
      if (file.size > maxImageMb * 1024 * 1024) {
        throw imagesError(`Each image must be at most ${maxImageMb} MB`);
      }
      const type = detectImageType(file.buffer);
      if (!type) throw imagesError('Only JPG, PNG or WEBP images are allowed');
      return { buffer: file.buffer, type };
    });
  }

  /** Saves the images and returns their keys. On a failure, removes the ones already saved. */
  async save(images: readonly CheckedImage[]): Promise<string[]> {
    const keys: string[] = [];
    try {
      for (const image of images) {
        keys.push(
          await this.storage.save(EVIDENCE_FOLDER, {
            buffer: image.buffer,
            contentType: image.type.contentType,
          }),
        );
      }
      return keys;
    } catch (error) {
      await this.discard(keys);
      throw error;
    }
  }

  /** Removes saved images when the request that saved them failed. Never throws. */
  async discard(keys: readonly string[]): Promise<void> {
    if (keys.length === 0) return;
    await this.storage.delete(keys).catch(() => undefined);
  }

  /** 15-minute links for stored keys (the images stay private). */
  links(keys: readonly string[]): string[] {
    return keys.map((key) => this.storage.signedUrl(key));
  }
}

function imagesError(message: string): AppException {
  return new AppException(
    HttpStatus.BAD_REQUEST,
    'VALIDATION_ERROR',
    'Some fields are invalid',
    [{ field: 'images', message }],
  );
}
