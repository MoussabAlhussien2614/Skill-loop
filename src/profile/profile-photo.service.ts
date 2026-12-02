import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppException } from '../common/app.exception.js';
import { SettingsService } from '../settings/settings.service.js';
import { detectImageType, type ImageType } from '../storage/image-type.js';
import { StorageService } from '../storage/storage.service.js';
import type { Me } from '../users/me.mapper.js';
import { User } from '../users/user.entity.js';
import type { UploadedPhoto } from './photo-file.interceptor.js';
import { ProfileService } from './profile.service.js';

/** The public storage folder for profile photos (see PUBLIC_FOLDERS). */
export const AVATAR_FOLDER = 'avatars';
export const MAX_IMAGE_MB_SETTING = 'upload.max_image_mb';

const photoError = (message: string) =>
  new AppException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Some fields are invalid', [
    { field: 'photo', message },
  ]);

@Injectable()
export class ProfilePhotoService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: StorageService,
    private readonly settings: SettingsService,
    private readonly profile: ProfileService,
  ) {}

  /** PROF-02, NFR-04: checks the bytes, saves the file, swaps it in, then removes the old one. */
  async set(userId: string, file: UploadedPhoto | undefined): Promise<Me> {
    const image = await this.check(file);
    const key = await this.storage.save(AVATAR_FOLDER, {
      buffer: image.buffer,
      contentType: image.type.contentType,
    });

    let previous: string | null;
    try {
      previous = await this.swap(userId, this.storage.publicUrl(key));
    } catch (error) {
      await this.storage.delete([key]).catch(() => undefined); // the new file was never used
      throw error;
    }
    await this.removeFile(previous);
    return this.profile.getMe(userId);
  }

  /** PROF-02. Removing a photo that is not there is fine (204 either way). */
  async remove(userId: string): Promise<void> {
    await this.removeFile(await this.swap(userId, null));
  }

  /** Sets the photo with the member's row locked, and returns the link it replaced. */
  private swap(userId: string, photoUrl: string | null): Promise<string | null> {
    return this.dataSource.transaction(async (manager) => {
      const user = await manager.findOne(User, { where: { id: userId }, lock: { mode: 'pessimistic_write' } });
      if (!user) throw new AppException(401, 'INVALID_TOKEN', 'Invalid or expired token');
      await manager.update(User, { id: userId }, { photoUrl });
      return user.photoUrl;
    });
  }

  /** Best effort: a file that cannot be removed is only wasted space, never an error for the member. */
  private async removeFile(url: string | null): Promise<void> {
    const key = url ? this.storage.keyFromPublicUrl(url) : null;
    if (key) await this.storage.delete([key]).catch(() => undefined);
  }

  private async check(file: UploadedPhoto | undefined): Promise<{ buffer: Buffer; type: ImageType }> {
    if (!file) throw photoError('A photo file is required');

    const maxMb = await this.settings.getNumber(MAX_IMAGE_MB_SETTING);
    if (file.size > maxMb * 1024 * 1024) throw photoError(`The photo must be at most ${maxMb} MB`);

    const type = detectImageType(file.buffer); // from the bytes: the name and Content-Type are never trusted
    if (!type) throw photoError('Only JPG, PNG or WEBP images are allowed');
    return { buffer: file.buffer, type };
  }
}