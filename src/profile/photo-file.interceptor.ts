import {
  HttpException,
  HttpStatus,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
  type Type,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Observable } from 'rxjs';
import { AppException } from '../common/app.exception.js';

/** The fixed upper bound for the upload itself; the `upload.max_image_mb` setting can only lower it. */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

/** What multer hands over (memory storage: the bytes are in `buffer`). */
export interface UploadedPhoto {
  buffer: Buffer;
  size: number;
  originalname: string;
}

const MulterPhoto = FileInterceptor('photo', {
  // No `storage`: the bytes stay in memory so they can be checked before anything is written.
  limits: { fileSize: PHOTO_MAX_BYTES, files: 1 },
});

/**
 * Reads one `photo` from a multipart body. Multer's own refusals (too big, another file field,
 * not multipart) become 400 VALIDATION_ERROR on `photo`, the only error the contract lists.
 */
@Injectable()
export class PhotoFileInterceptor implements NestInterceptor {
  private readonly multer: NestInterceptor = new (MulterPhoto as Type<NestInterceptor>)();

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    try {
      return await this.multer.intercept(context, next);
    } catch (error) {
      if (error instanceof HttpException) {
        const message =
          error.getStatus() === HttpStatus.PAYLOAD_TOO_LARGE
            ? `The photo must be at most ${PHOTO_MAX_BYTES / (1024 * 1024)} MB`
            : error.message;
        throw new AppException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Some fields are invalid', [
          { field: 'photo', message },
        ]);
      }
      throw error;
    }
  }
}