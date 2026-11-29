import {
  type INestApplication,
  StandardSchemaValidationPipe,
} from '@nestjs/common';
import { HttpErrorFilter } from './common/http-error.filter.js';

/** Global HTTP setup shared by main.ts and the e2e tests. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.useGlobalFilters(new HttpErrorFilter());
  app.enableCors({
    origin: true,
    credentials: true,
  });
}
