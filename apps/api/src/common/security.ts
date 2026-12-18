import { json, NextFunction, Request, Response, urlencoded } from 'express';
import { randomUUID } from 'crypto';
import { CORRELATION_HEADER, ErrorBody } from './errors';
import { FailureWindow } from '../auth/login-limits';
import { isProductionEnv } from './runtime';

/**
 * 6f hardening: the API's own safety headers, request rate limits and body parsing. Caddy adds HSTS and the same
 * basic headers in front (infra/staging/Caddyfile); these hold when the API is reached without it.
 */

/** Content-Security-Policy of API answers (JSON and files): nothing may run, load or frame them. */
export const API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
/** Swagger UI (/docs) loads its own script and styles from the API. */
export const DOCS_CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'";

export function securityHeaders(req: Request, res: Response, next: NextFunction) {
  res.removeHeader('X-Powered-By');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Content-Security-Policy', req.path.startsWith('/docs') ? DOCS_CSP : API_CSP);
  // Answers carry company data: never kept by a shared cache. Files set their own disposition.
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  if (isProductionEnv()) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

/** CORS origins: CORS_ORIGINS (comma separated) when set; otherwise any origin (tokens are bearer headers, not cookies). */
export function corsOrigins(env = process.env.CORS_ORIGINS): string[] | true {
  const list = (env ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return list.length ? list : true;
}

/** Plain-words error body for a refusal raised before a route runs (rate limit, body parsing). */
function send(req: Request & { correlationId?: string }, res: Response, statusCode: number, code: string, message: string, extra: object = {}) {
  const correlationId = req.correlationId ?? randomUUID();
  const body: ErrorBody & object = { statusCode, code, message, correlationId, ...extra };
  res.status(statusCode).setHeader(CORRELATION_HEADER, correlationId).json(body);
}

/** A rule of the request rate limit: at most `max` requests per client address in `windowMs` on paths matching `match`. */
export interface RateRule { name: string; match: (method: string, path: string) => boolean; max: number; windowMs: number }

const num = (v: string | undefined, d: number) => (v && Number(v) > 0 ? Number(v) : d);

/**
 * Default rules, tightest first; each is set by environment variables (docs/DEPLOYMENT.md):
 * - auth: sign-in, refresh, sign-out and password change, RATE_AUTH_MAX (30) per RATE_AUTH_WINDOW_SECONDS (60);
 * - heavy: imports, exports, prints and report files, RATE_HEAVY_MAX (30) per RATE_HEAVY_WINDOW_SECONDS (60);
 * - api: every other API call, RATE_API_MAX (600) per RATE_API_WINDOW_SECONDS (60).
 * The sign-in failure locks (per username and per address) stay as they are on top of these.
 */
export function defaultRateRules(env = process.env): RateRule[] {
  return [
    { name: 'auth', match: (m, p) => m === 'POST' && /^\/api\/v1\/auth\/(login|refresh|logout|password)\b/.test(p), max: num(env.RATE_AUTH_MAX, 30), windowMs: num(env.RATE_AUTH_WINDOW_SECONDS, 60) * 1000 },
    { name: 'heavy', match: (_m, p) => /^\/api\/v1(\/.*)?\/(import|export|print|pdf|26q)(\/|$)/.test(p), max: num(env.RATE_HEAVY_MAX, 30), windowMs: num(env.RATE_HEAVY_WINDOW_SECONDS, 60) * 1000 },
    { name: 'api', match: (_m, p) => p.startsWith('/api/') && p !== '/api/v1/health' && !p.startsWith('/api/v1/health/'), max: num(env.RATE_API_MAX, 600), windowMs: num(env.RATE_API_WINDOW_SECONDS, 60) * 1000 },
  ];
}

/**
 * Request rate limit per client address, kept in memory by each API instance (16: shared limits need Redis when
 * more than one API instance runs). The first matching rule counts the request; over its limit the answer is
 * 429 RATE_LIMITED with Retry-After. RATE_LIMIT=off turns it off (the e2e tests, which send many requests).
 */
export function rateLimiter(rules = defaultRateRules()) {
  const windows = new Map(rules.map((r) => [r.name, new FailureWindow(r.max, r.windowMs)]));
  const middleware = (req: Request, res: Response, next: NextFunction) => {
    if (process.env.RATE_LIMIT === 'off') return next();
    const rule = rules.find((r) => r.match(req.method, req.path));
    if (!rule) return next();
    const w = windows.get(rule.name)!;
    const key = String(req.ip ?? req.socket?.remoteAddress ?? 'unknown');
    const wait = w.blockedFor(key);
    if (wait) {
      res.setHeader('Retry-After', String(Math.ceil(wait / 1000)));
      return send(req, res, 429, 'RATE_LIMITED', `Too many requests from this computer. Try again in ${Math.ceil(wait / 1000)} seconds.`, { retryAfterSeconds: Math.ceil(wait / 1000) });
    }
    w.add(key);
    next();
  };
  return Object.assign(middleware, { reset: () => windows.forEach((w) => w.clear()) });
}

/** Body-parser errors in our error body: never the parser's own text, stack or HTML page. */
export function bodyError(err: { type?: string; status?: number } | undefined, req: Request, res: Response, next: NextFunction) {
  if (!err) return next();
  if (err.type === 'entity.too.large') return send(req, res, 413, 'PAYLOAD_TOO_LARGE', 'The request is too large');
  if (err.type === 'entity.parse.failed') return send(req, res, 400, 'BAD_JSON', 'The request body is not valid JSON');
  if (err.type === 'charset.unsupported' || err.type === 'encoding.unsupported') return send(req, res, 415, 'UNSUPPORTED_ENCODING', 'Send the request as UTF-8 JSON');
  return send(req, res, err.status && err.status >= 400 && err.status < 500 ? err.status : 400, 'BAD_REQUEST', 'The request could not be read');
}

/**
 * JSON and form parsers with the limit of JSON_BODY_LIMIT (default 100kb, as before). Named jsonParser and urlencodedParser so
 * Nest does not add its own (ExpressAdapter.isMiddlewareApplied looks for these names), whose errors would bypass
 * the error body.
 */
export function bodyParsers(limit = process.env.JSON_BODY_LIMIT || '100kb') {
  const j = json({ limit });
  const f = urlencoded({ extended: true, limit });
  const jsonParser = (req: Request, res: Response, next: NextFunction) => j(req, res, (err?: unknown) => bodyError(err as never, req, res, next));
  const urlencodedParser = (req: Request, res: Response, next: NextFunction) => f(req, res, (err?: unknown) => bodyError(err as never, req, res, next));
  return { jsonParser, urlencodedParser };
}
