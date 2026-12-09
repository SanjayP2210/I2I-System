import { INestApplication, ValidationPipe } from '@nestjs/common';
import { AllExceptionsFilter, correlationId, validationFailed } from './common/errors';

/** Shared by main.ts and the e2e tests, so tests exercise the same prefix, CORS, validation and errors as production. */
export function configureApp(app: INestApplication): INestApplication {
  app.setGlobalPrefix('api/v1');
  app.enableCors({ exposedHeaders: ['X-Correlation-Id'] });
  app.use(correlationId);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, exceptionFactory: validationFailed }));
  app.useGlobalFilters(new AllExceptionsFilter());
  return app;
}
