import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp, configureCors } from './app.setup.js';

async function bootstrap() {
  // rawBody: the payment webhook verifies its signature on the exact bytes (PAY-R3).
  const app = await NestFactory.create(AppModule, { rawBody: true });
  configureApp(app);
  configureCors(app);
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
