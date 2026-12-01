import { Logger, type INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from './config/env.validation.js';
import { HttpErrorFilter } from './common/http-error.filter.js';
import type { NestExpressApplication } from '@nestjs/platform-express';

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

/**
 * Tells Express how many reverse proxies are in front of the API, so `req.ip` (used by the
 * login, register and forgot-password limiters) is the real client and not the proxy.
 * Only main.ts calls it, like configureCors.
 */
export function configureProxy(app: NestExpressApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const hops = config.get('TRUST_PROXY_HOPS', { infer: true });
  if (hops > 0) {
    app.set('trust proxy', hops);
    new Logger('Bootstrap').log(`Trusting ${hops} proxy hop(s) for client IPs`);
  }
}