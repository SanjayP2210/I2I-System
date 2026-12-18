import { ConsoleLogger, LoggerService, LogLevel } from '@nestjs/common';
import { AsyncLocalStorage } from 'async_hooks';
import type { NextFunction, Request, Response } from 'express';

/**
 * 6f structured logging. Every log line of a request carries its correlation id (the X-Correlation-Id the caller
 * sees in an error), through await and promises, by AsyncLocalStorage. LOG_FORMAT=json (default on staging,
 * APP_ENV=staging, and in production, NODE_ENV=production) writes one JSON object per line; otherwise Nest's readable lines. No secret reaches a log:
 * redact() masks secret-looking keys and values in every message and object logged.
 */
export interface LogContext { correlationId: string; userId?: string; tenantId?: string }
export const logContext = new AsyncLocalStorage<LogContext>();

/** Keys whose values never appear in a log, at any depth (password, newPassword, smtpPassword, refreshToken, ...). */
const SECRET_KEY = /password|passwd|passphrase|^pass$|secret|token|authorization|cookie|api[-_]?key|credential|private[-_]?key|^otp$|^pin$/i;
/** Values that look like secrets inside free text. */
const SECRET_TEXT: [RegExp, string][] = [
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [redacted]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[redacted-jwt]'],
  [/(postgres(?:ql)?|redis|amqp|smtps?):\/\/([^:/@\s]+):([^@\s]+)@/gi, '$1://$2:[redacted]@'],
  [/("?(?:password|passwd|secret|token|refreshToken|accessToken|apiKey|clientSecret)"?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,}&]+)/gi, '$1[redacted]'],
];
export const REDACTED = '[redacted]';

export function redactText(s: string): string {
  return SECRET_TEXT.reduce((t, [re, to]) => t.replace(re, to), s);
}

/** A copy of any value with secrets masked: secret keys by name, secret-looking text by pattern. */
export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactText(value);
  if (value instanceof Error) return { name: value.name, message: redactText(value.message), stack: value.stack ? redactText(value.stack) : undefined };
  if (value === null || typeof value !== 'object' || depth > 6) return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (Buffer.isBuffer(value)) return `[${value.length} bytes]`;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SECRET_KEY.test(k) ? REDACTED : redact(v, depth + 1)]));
}

export const jsonLogs = (env = process.env) => (env.LOG_FORMAT ? env.LOG_FORMAT === 'json' : env.APP_ENV === 'staging' || env.NODE_ENV === 'production');

/** One log line as JSON: time, level, context, message, the request's ids, any extra fields; all redacted. */
export function logLine(level: string, message: unknown, context?: string, extra: Record<string, unknown> = {}): string {
  const ctx = logContext.getStore();
  const msg = typeof message === 'string' ? redactText(message) : redact(message);
  return JSON.stringify({ time: new Date().toISOString(), level, ...(context ? { context } : {}), ...(ctx ?? {}), msg, ...(redact(extra) as object) });
}

/**
 * The app's logger (main.ts, worker.ts). JSON lines when jsonLogs(); otherwise Nest's console format with the
 * correlation id in front and the same redaction.
 */
export class AppLogger extends ConsoleLogger implements LoggerService {
  private readonly json = jsonLogs();
  constructor(levels: LogLevel[] = (process.env.LOG_LEVEL ?? 'log,warn,error').split(',').map((l) => l.trim()) as LogLevel[]) {
    super();
    this.setLogLevels(levels);
  }
  private write(level: LogLevel, message: unknown, rest: unknown[]) {
    if (!this.isLevelEnabled(level)) return;
    const context = typeof rest[rest.length - 1] === 'string' ? (rest[rest.length - 1] as string) : this.context;
    const stack = level === 'error' && typeof rest[0] === 'string' && rest.length > 1 ? (rest[0] as string) : undefined;
    if (this.json) {
      const out = logLine(level, message, context, stack ? { stack } : {});
      (level === 'error' || level === 'warn' ? process.stderr : process.stdout).write(out + '\n');
      return;
    }
    const id = logContext.getStore()?.correlationId;
    const text = typeof message === 'string' ? redactText(message) : JSON.stringify(redact(message));
    const args: unknown[] = [id ? `[${id}] ${text}` : text, ...(stack ? [redactText(stack)] : []), ...(context ? [context] : [])];
    (super[level as 'log'] as (...a: unknown[]) => void).apply(this, args);
  }
  log(message: unknown, ...rest: unknown[]) { this.write('log', message, rest); }
  warn(message: unknown, ...rest: unknown[]) { this.write('warn', message, rest); }
  error(message: unknown, ...rest: unknown[]) { this.write('error', message, rest); }
  debug(message: unknown, ...rest: unknown[]) { this.write('debug', message, rest); }
  verbose(message: unknown, ...rest: unknown[]) { this.write('verbose', message, rest); }
}

/**
 * One line per finished API request: method, path without the query string (a query may carry a search word or a
 * token), status, milliseconds, and the user and company ids once signed in. Never a body or a header.
 * LOG_REQUESTS=off turns it off.
 */
export function requestLog(logger: Pick<LoggerService, 'log' | 'warn'> = new AppLogger()) {
  return (req: Request & { correlationId?: string; user?: { userId?: string; tenantId?: string } }, res: Response, next: NextFunction) => {
    if (process.env.LOG_REQUESTS === 'off' || !req.path.startsWith('/api/')) return next();
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number((process.hrtime.bigint() - start) / 1_000_000n);
      const who = req.user ? ` user=${req.user.userId} tenant=${req.user.tenantId}` : '';
      const line = `${req.method} ${req.path} ${res.statusCode} ${ms}ms${who}`;
      // 'finish' runs outside the request's async context: run the line in it again for the correlation id.
      const ctx = { correlationId: req.correlationId ?? '-', ...(req.user ? { userId: req.user.userId, tenantId: req.user.tenantId } : {}) };
      logContext.run(ctx, () => (res.statusCode >= 500 ? logger.warn(line, 'Request') : logger.log(line, 'Request')));
    });
    next();
  };
}
