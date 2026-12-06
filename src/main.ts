import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp, configureCors, configureProxy } from './app.setup.js';
import { configureApiDocs } from './api-docs/api-docs.js';

async function bootstrap() {
  // rawBody: the payment webhook verifies its signature on the exact bytes (PAY-R3).
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  app.enableShutdownHooks();
  configureApp(app);
  configureCors(app);
  configureProxy(app);
  // Development only: the API contract at /api/docs (skipped in production or without docs/).
  configureApiDocs(app);
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
