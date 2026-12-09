import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { map, Observable } from 'rxjs';
import { AuthUser } from './auth';

/** Role hidden fields are stored snake_case (purchase_rate); API rows use camelCase (purchaseRate). */
const toCamel = (field: string) => field.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

/** The camelCase keys to remove for a user's hidden fields. */
export const hiddenKeys = (fields: Iterable<string>): Set<string> => new Set([...fields].map(toCamel));

const isPlainObject = (v: unknown): v is Record<string, unknown> => {
  if (v === null || typeof v !== 'object') return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

/**
 * Returns a copy of a value without any hidden key, at any depth: the record, its lines, an audit snapshot.
 * Only plain objects and arrays are walked, so Decimal and Date values come through as they are. The input is not changed.
 */
export function stripHiddenDeep<T>(value: T, keys: ReadonlySet<string>): T {
  if (!keys.size) return value;
  if (Array.isArray(value)) return value.map((v) => stripHiddenDeep(v, keys)) as T;
  if (!isPlainObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) if (!keys.has(k)) out[k] = stripHiddenDeep(v, keys);
  return out as T;
}

/**
 * 02 rule 7 and 01_DECISIONS #32: hidden fields never reach the browser and cannot be written. On every
 * signed-in request this removes the user's hidden fields from the JSON body before validation (so no handler can
 * save them) and from the response. File uploads are not JSON: the import applies the same rule to its rows.
 */
@Injectable()
export class HiddenFieldsInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<{ user?: AuthUser; body?: unknown }>();
    const keys = hiddenKeys(req.user?.hiddenFields ?? []);
    if (!keys.size) return next.handle();
    if (req.body !== undefined) req.body = stripHiddenDeep(req.body, keys);
    return next.handle().pipe(map((data) => stripHiddenDeep(data, keys)));
  }
}
