import {
  type INestApplication,
  StandardSchemaValidationPipe,
} from '@nestjs/common';
import { HttpErrorFilter } from './common/http-error.filter.js';

export interface AppSetupOptions {
  /** Browser origins allowed to call the API (env CORS_ORIGINS). Empty = no CORS. */
  corsOrigins?: string[];
}

/**
 * Global HTTP setup shared by main.ts and the e2e tests. The app must be
 * created with `{ rawBody: true }`: the payment webhook checks its signature
 * on the exact bytes the gateway sent (PAY-R3).
 */
export function configureApp(
  app: INestApplication,
  options: AppSetupOptions = {},
): void {
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.useGlobalFilters(new HttpErrorFilter());
  if (options.corsOrigins?.length) {
    // An allow-list, never `origin: true`: with credentials, reflecting any
    // origin would let every website call the API as the signed-in member.
    app.enableCors({ origin: options.corsOrigins, credentials: true });
  }
}
