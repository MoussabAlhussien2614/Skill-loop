import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import type { Env } from './config/env.validation.js';

async function bootstrap() {
  // rawBody: the payment webhook verifies its signature on the raw bytes.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  configureApp(app, {
    corsOrigins: config.get('CORS_ORIGINS', { infer: true }),
  });
  await app.listen(config.get('PORT', { infer: true }));
}
await bootstrap();
