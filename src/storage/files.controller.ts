import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import {
  Controller,
  Get,
  HttpStatus,
  Param,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { Public } from '../auth/authorization.decorators.js';
import type { Response } from 'express';
import { AppException } from '../common/app.exception.js';
import { LocalStorageService } from './local-storage.service.js';

/**
 * Serves files of LocalStorageService through their signed links. Public (the
 * signature is the permission), so it refuses everything else:
 * - a key that isn't `<folder>/<uuid>.<ext>` is never looked up (no `..`);
 * - the HMAC is compared in constant time, and the expiry is checked;
 * - the stored content type is sent with `nosniff`, so a browser never runs
 *   a file as something else.
 */
@Controller('files')
export class FilesController {
  constructor(private readonly storage: LocalStorageService) { }

  @Public()
  @Get(':folder/:name')
  async get(
    @Param('folder') folder: string,
    @Param('name') name: string,
    @Query('expires') expires: string | undefined,
    @Query('signature') signature: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const key = `${folder}/${name}`;
    const path = this.storage.pathOf(key);
    const contentType = this.storage.contentTypeOf(key);
    if (!path || !contentType) throw notFound();

    const isPublic = this.storage.isPublic(key);
    if (
      !isPublic &&
      this.storage.checkLink(key, firstValue(expires), firstValue(signature)) !== 'ok'
    ) {
      throw new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'This link is invalid or has expired');
    }

    const info = await stat(path).catch(() => null);
    if (!info?.isFile()) throw notFound();

    res.set({
      'Content-Type': contentType,
      'Content-Length': String(info.size),
      'X-Content-Type-Options': 'nosniff',
      // A public file never changes (a new upload gets a new random name), so it can be cached for a year.
      'Cache-Control': isPublic ? 'public, max-age=31536000, immutable' : 'private, no-store',
      'Content-Disposition': 'inline',
    });
    return new StreamableFile(createReadStream(path));
  }
}

/** `?expires=1&expires=2` arrives as an array: use none of it. */
function firstValue(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function notFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Not found');
}
