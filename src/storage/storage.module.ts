import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { Logger, Module, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation.js';
import { FilesController } from './files.controller.js';
import { LocalStorageService } from './local-storage.service.js';
import { StorageService } from './storage.service.js';

/**
 * File storage (NFR-04). Other modules inject `StorageService` only. Today it
 * is the local disk; an S3 class later is chosen here, like the payment
 * gateway in payments.module.ts.
 */
@Module({
  providers: [
    {
      provide: LocalStorageService,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        let signingKey = config.get('STORAGE_SIGNING_KEY', { infer: true });
        if (!signingKey) {
          // Env validation requires the key in production; elsewhere links
          // simply stop working after a restart.
          new Logger('StorageModule').warn(
            'STORAGE_SIGNING_KEY is not set: using a random key until the app restarts',
          );
          signingKey = randomBytes(32).toString('base64url');
        }
        return new LocalStorageService({
          root: resolve(config.get('STORAGE_LOCAL_ROOT', { infer: true })),
          signingKey,
          apiUrl: config.get('API_URL', { infer: true }),
        });
      },
    },
    { provide: StorageService, useExisting: LocalStorageService },
  ],
  controllers: [FilesController],
  exports: [StorageService],
})
export class StorageModule implements OnModuleInit {
  constructor(private readonly local: LocalStorageService) {}

  onModuleInit(): Promise<void> {
    return this.local.ensureRoot();
  }
}
