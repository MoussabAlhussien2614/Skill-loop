import { type INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from './config/env.validation.js';
import { HttpErrorFilter } from './common/http-error.filter.js';

/** Global HTTP setup shared by main.ts and the tests. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.useGlobalFilters(new HttpErrorFilter());
}

/** Browser access for the frontend. Only main.ts calls it, so tests don't need a ConfigService. */
export function configureCors(app: INestApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  app.enableCors({
    origin: config.get('APP_URL', { infer: true }).replace(/\/$/, ''),
    exposedHeaders: ['Retry-After'], // otherwise the browser hides it from the frontend
  });
}