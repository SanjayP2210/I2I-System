import { ArgumentsHost, BadRequestException, Catch, ExceptionFilter, HttpException, HttpStatus, Logger, ValidationError } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { logContext, redactText } from './logging';

/**
 * Error body of every failed request (04 API conventions, 01_DECISIONS #33):
 * { statusCode, code, message, fieldErrors?, correlationId }. The message is plain words for the user; the
 * correlation id is also in the X-Correlation-Id header and in the server log, for support.
 */
export interface ErrorBody {
  statusCode: number;
  code: string;
  message: string;
  fieldErrors?: { field: string; message: string }[];
  /** An import refused for its row errors (6g): every failing row, so the caller can show or download them. */
  rows?: { row: number; message: string }[];
  correlationId: string;
}

export const CORRELATION_HEADER = 'X-Correlation-Id';
const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/;

/** Gives every request a correlation id: the caller's (if it looks safe) or a new one, echoed in the response. */
export function correlationId(req: Request & { correlationId?: string }, res: Response, next: NextFunction) {
  const given = req.header(CORRELATION_HEADER);
  req.correlationId = given && SAFE_ID.test(given) ? given : randomUUID();
  res.setHeader(CORRELATION_HEADER, req.correlationId);
  // Every log line written while this request runs carries its id (logging.ts).
  logContext.run({ correlationId: req.correlationId }, next);
}

/** class-validator errors as field errors with dotted paths (gsp.provider). */
export function flattenValidation(errors: ValidationError[], parent = ''): { field: string; message: string }[] {
  return errors.flatMap((e) => {
    const field = parent ? `${parent}.${e.property}` : e.property;
    const own = Object.values(e.constraints ?? {}).map((message) => ({ field, message }));
    return [...own, ...flattenValidation(e.children ?? [], field)];
  });
}

/** Used by the global ValidationPipe. */
export function validationFailed(errors: ValidationError[]) {
  const fieldErrors = flattenValidation(errors);
  return new BadRequestException({
    code: 'VALIDATION_FAILED',
    message: `Some fields are not valid: ${[...new Set(fieldErrors.map((f) => f.field))].join(', ')}`,
    fieldErrors,
  });
}

const DEFAULT_CODE: Record<number, string> = {
  400: 'BAD_REQUEST', 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE', 422: 'UNPROCESSABLE', 429: 'TOO_MANY_REQUESTS',
};

/**
 * A refusal raised by one of our database triggers (SQLSTATE P0001), as the standard error body. Prisma reports it as a
 * known request error (raw SQL, P2010 with meta.code P0001) or an unknown request error (a model query), so the
 * database message is matched. The message sent is our own plain words, never the SQL text.
 */
export function dbRuleRefusal(err: unknown, correlation: string): ErrorBody | null {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) && !(err instanceof Prisma.PrismaClientUnknownRequestError)) return null;
  const text = `${err.message} ${err instanceof Prisma.PrismaClientKnownRequestError ? JSON.stringify(err.meta ?? {}) : ''}`;
  if (/does not balance/i.test(text)) {
    return { statusCode: HttpStatus.UNPROCESSABLE_ENTITY, code: 'VOUCHER_NOT_BALANCED', message: 'The voucher does not balance: its debits and credits differ, so nothing was posted', correlationId: correlation };
  }
  const year = /YEAR_(HARD|SOFT)_CLOSED: ([^\n"\\]+)/.exec(text);
  if (year) return { statusCode: HttpStatus.BAD_REQUEST, code: `YEAR_${year[1]}_CLOSED`, message: year[2].trim(), correlationId: correlation };
  if (/append-only|\blocked\b/i.test(text)) {
    return { statusCode: HttpStatus.CONFLICT, code: 'RECORD_LOCKED', message: 'This record is posted or locked and cannot be changed: post a reversing entry instead', correlationId: correlation };
  }
  return null;
}

/** Turns any thrown error into the error body. Internal details (stack, SQL) are logged, never sent. */
export function toErrorBody(err: unknown, correlation: string): ErrorBody {
  const refused = dbRuleRefusal(err, correlation);
  if (refused) return refused;
  if (err instanceof HttpException) {
    const status = err.getStatus();
    const r = err.getResponse();
    const o = (typeof r === 'object' && r !== null ? r : { message: r }) as { code?: string; message?: unknown; fieldErrors?: ErrorBody['fieldErrors']; rows?: ErrorBody['rows'] };
    const message = Array.isArray(o.message) ? o.message.join('; ') : typeof o.message === 'string' ? o.message : err.message;
    return { statusCode: status, code: o.code ?? DEFAULT_CODE[status] ?? (status >= 500 ? 'INTERNAL_ERROR' : 'ERROR'), message, ...(o.fieldErrors ? { fieldErrors: o.fieldErrors } : {}), ...(o.rows ? { rows: o.rows } : {}), correlationId: correlation };
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      const fields = ([] as string[]).concat((err.meta?.target as string[] | string | undefined) ?? []).filter((f) => f !== 'tenant_id' && f !== 'tenantId');
      return {
        statusCode: HttpStatus.CONFLICT, code: 'DUPLICATE',
        message: `A record with this ${fields.join(' and ') || 'value'} already exists`,
        fieldErrors: fields.map((field) => ({ field, message: 'Already used by another record' })),
        correlationId: correlation,
      };
    }
    if (err.code === 'P2025') return { statusCode: 404, code: 'NOT_FOUND', message: 'Not found', correlationId: correlation };
  }
  return {
    statusCode: HttpStatus.INTERNAL_SERVER_ERROR, code: 'INTERNAL_ERROR',
    message: `Something went wrong on our side. Quote reference ${correlation} to support.`, correlationId: correlation,
  };
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly log = new Logger('Error');

  catch(err: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request & { correlationId?: string }>();
    const res = ctx.getResponse<Response>();
    const correlation = req.correlationId ?? randomUUID();
    const body = toErrorBody(err, correlation);
    if (body.statusCode >= 500) {
      // The path without its query string, and secrets masked: the log never holds a token or a password.
      this.log.error(redactText(`${correlation} ${req.method} ${req.path}: ${err instanceof Error ? err.stack ?? err.message : String(err)}`));
    }
    if (!res.headersSent) res.status(body.statusCode).setHeader(CORRELATION_HEADER, correlation).json(body);
  }
}
