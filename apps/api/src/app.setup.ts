import { INestApplication, ValidationPipe } from '@nestjs/common';
import { json, NextFunction, Request, Response } from 'express';
import { AllExceptionsFilter, correlationId, validationFailed } from './common/errors';

/** Shared by main.ts and the e2e tests, so tests exercise the same prefix, CORS, validation and errors as production. */
export function configureApp(app: INestApplication): INestApplication {
  app.setGlobalPrefix('api/v1');
  app.enableCors({ exposedHeaders: ['X-Correlation-Id'] });
  app.use(correlationId);
  // The print profile carries the company logo (at most 300 KB, as base64): above the default 100 KB of a JSON body.
  // Wrapped: Nest leaves out its own parser for every route when it finds a middleware named jsonParser.
  const logoBody = json({ limit: '500kb' });
  app.use('/api/v1/settings/print-profile', (req: Request, res: Response, next: NextFunction) => logoBody(req, res, next));
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, exceptionFactory: validationFailed }));
  app.useGlobalFilters(new AllExceptionsFilter());
  return app;
}
