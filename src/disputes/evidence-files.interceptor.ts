import {
  HttpException,
  HttpStatus,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
  type Type,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Observable } from 'rxjs';
import { AppException } from '../common/app.exception.js';
import {
  UPLOAD_MAX_FILE_BYTES,
  UPLOAD_MAX_FILES,
} from './disputes.constants.js';

/** What multer hands over for each file (memory storage: the bytes are in `buffer`). */
export interface UploadedImage {
  buffer: Buffer;
  size: number;
  originalname: string;
}

const MulterImages = FilesInterceptor('images', UPLOAD_MAX_FILES, {
  // No `storage`: multer keeps the files in memory, so the bytes can be
  // checked before anything is written (at most 5 x 5 MB per request).
  limits: { fileSize: UPLOAD_MAX_FILE_BYTES, files: UPLOAD_MAX_FILES },
});

/**
 * Reads up to 5 `images` from a multipart body. Multer's own refusals (a file
 * over 5 MB, a 6th file, another file field) become 400 VALIDATION_ERROR on
 * `images`: the only error the contract lists for these routes.
 */
@Injectable()
export class EvidenceFilesInterceptor implements NestInterceptor {
  private readonly multer: NestInterceptor = new (
    MulterImages as Type<NestInterceptor>
  )();

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    try {
      return await this.multer.intercept(context, next);
    } catch (error) {
      // Only multer's errors land here: the handler runs later, inside the observable.
      if (error instanceof HttpException) {
        const message =
          error.getStatus() === HttpStatus.PAYLOAD_TOO_LARGE
            ? `Each image must be at most ${UPLOAD_MAX_FILE_BYTES / (1024 * 1024)} MB`
            : error.message === 'Too many files'
              ? `At most ${UPLOAD_MAX_FILES} images`
              : error.message;
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          'VALIDATION_ERROR',
          'Some fields are invalid',
          [{ field: 'images', message }],
        );
      }
      throw error;
    }
  }
}
