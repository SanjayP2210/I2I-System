import { INestApplication, ValidationPipe } from '@nestjs/common';
import { json, NextFunction, Request, Response } from 'express';
import { AllExceptionsFilter, correlationId, validationFailed } from './common/errors';
import { bodyError, bodyParsers, corsOrigins, rateLimiter, securityHeaders } from './common/security';
import { requestLog } from './common/logging';
import { closeWindowStore } from './common/window-store';

/** Shared by main.ts and the e2e tests, so tests exercise the same prefix, CORS, validation and errors as production. */
export function configureApp(app: INestApplication): INestApplication {
  app.setGlobalPrefix('api/v1');
  app.enableCors({ origin: corsOrigins(), exposedHeaders: ['X-Correlation-Id', 'Retry-After'] });
  app.use(correlationId);
  // 6f: safety headers, one log line per request, request rate limits (docs/DEPLOYMENT.md lists the settings).
  app.use(securityHeaders);
  app.use(requestLog());
  app.use(rateLimiter());
  // The print profile carries the company logo (at most 300 KB, as base64): above the default 100 KB of a JSON body.
  // Wrapped: Nest leaves out its own parser for every route when it finds a middleware named jsonParser.
  const logoBody = json({ limit: '500kb' });
  app.use('/api/v1/settings/print-profile', (req: Request, res: Response, next: NextFunction) => logoBody(req, res, (err?: unknown) => bodyError(err as never, req, res, next)));
  // Every other body: JSON_BODY_LIMIT, and a parse error answered in the standard error body (never the parser's text).
  const { jsonParser, urlencodedParser } = bodyParsers();
  app.use(jsonParser);
  app.use(urlencodedParser);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, exceptionFactory: validationFailed }));
  app.useGlobalFilters(new AllExceptionsFilter());
  // The limit counters' Redis connection (common/window-store.ts) closes with the app.
  const close = app.close.bind(app);
  app.close = async () => { await close(); await closeWindowStore(); };
  return app;
}
