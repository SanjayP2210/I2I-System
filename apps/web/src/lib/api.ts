import { fileNameOf } from './listParams';

/**
 * Thin fetch wrapper for /api/v1. Every call sends the short-lived access token. On a 401 it swaps the refresh token
 * for a new pair once and retries; if that fails the user is signed out.
 */

const BASE = '/api/v1';
const ACCESS_KEY = 'erp.token';
const REFRESH_KEY = 'erp.refresh';
const CONTEXT_KEY = 'erp.context';

/** Branch and financial year (codes) chosen after sign-in; sent as X-Branch and X-FY on every call. Per tab. */
/** A random id this browser keeps for good (Registered Devices): sent at sign-in so the server knows the device. */
export function browserDeviceId(): string {
  const KEY = 'erp.deviceId';
  let id = localStorage.getItem(KEY);
  if (!id) { id = crypto.randomUUID(); localStorage.setItem(KEY, id); }
  return id;
}

export interface WorkContextChoice { branch: string; fy: string }
export const contextStore = {
  get: (): WorkContextChoice | null => {
    try { return JSON.parse(sessionStorage.getItem(CONTEXT_KEY) ?? 'null'); } catch { return null; }
  },
  set: (c: WorkContextChoice) => sessionStorage.setItem(CONTEXT_KEY, JSON.stringify(c)),
  clear: () => sessionStorage.removeItem(CONTEXT_KEY),
};

let onContextLost: () => void = () => {};
/** Called when the server refuses the stored branch or year (taken away, deactivated): the user must choose again. */
export const setContextLostHandler = (fn: () => void) => { onContextLost = fn; };
const CONTEXT_CODES = ['BRANCH_NOT_ALLOWED', 'FY_NOT_FOUND'];

export interface FieldError { field: string; message: string }

/**
 * A failed call, read from the server's error body: { statusCode, code, message, fieldErrors?, correlationId }.
 * The code is stable (VALIDATION_FAILED, VERSION_CONFLICT, DUPLICATE, LAST_ADMIN, ...); the message is for people.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string = 'ERROR',
    public fieldErrors: FieldError[] = [],
    public correlationId?: string,
  ) {
    super(message);
  }
}

let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

/** Per browser tab (sessionStorage): closing the tab ends what this tab knows of the session. */
export const tokenStore = {
  get: () => sessionStorage.getItem(ACCESS_KEY),
  refresh: () => sessionStorage.getItem(REFRESH_KEY),
  set: (p: { accessToken: string; refreshToken: string }) => {
    sessionStorage.setItem(ACCESS_KEY, p.accessToken);
    sessionStorage.setItem(REFRESH_KEY, p.refreshToken);
  },
  clear: () => { sessionStorage.removeItem(ACCESS_KEY); sessionStorage.removeItem(REFRESH_KEY); contextStore.clear(); },
};

const isAuthCall = (path: string) => /^\/auth\/(login|refresh|logout)\b/.test(path);

let refreshing: Promise<boolean> | null = null;

/** One refresh at a time: parallel 401s wait for the same swap (a refresh token works only once). */
export function refreshSession(): Promise<boolean> {
  const refreshToken = tokenStore.refresh();
  if (!refreshToken) return Promise.resolve(false);
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${BASE}/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }) });
      if (!res.ok) return false;
      tokenStore.set(await res.json());
      return true;
    } catch {
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/** Ends this tab's session on the server (best effort) and forgets the tokens. */
export function endSession(): void {
  const refreshToken = tokenStore.refresh();
  tokenStore.clear();
  if (refreshToken) {
    fetch(`${BASE}/auth/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }) }).catch(() => {});
  }
}

/** Builds the ApiError for a failed response from the server's error body (or from the status alone). */
export function apiErrorOf(status: number, statusText: string, body: unknown): ApiError {
  const b = (body ?? {}) as { code?: unknown; message?: unknown; fieldErrors?: unknown; correlationId?: unknown };
  const message = typeof b.message === 'string' ? b.message : Array.isArray(b.message) ? b.message.join('; ') : statusText;
  return new ApiError(
    status,
    message,
    typeof b.code === 'string' ? b.code : 'ERROR',
    Array.isArray(b.fieldErrors) ? (b.fieldErrors as FieldError[]) : [],
    typeof b.correlationId === 'string' ? b.correlationId : undefined,
  );
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const res = await authFetch(path, init);
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; } // e.g. an HTML error page from a proxy
  if (!res.ok) throw failed(path, res, data);
  return data as T;
}

/** The error for a failed response; signs out on a lost session and resets a refused branch or year. */
function failed(path: string, res: Response, data: unknown): ApiError {
  if (res.status === 401 && !isAuthCall(path)) onUnauthorized();
  const err = apiErrorOf(res.status, res.statusText, data);
  if (CONTEXT_CODES.includes(err.code) && contextStore.get()) { contextStore.clear(); onContextLost(); }
  return err;
}

/** Downloads a file (an export) with the session's token, saving it under the server's file name. */
export async function download(path: string, fallbackName: string): Promise<void> {
  const res = await authFetch(path, {});
  if (!res.ok) {
    const text = await res.text();
    let data: unknown = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    throw failed(path, res, data);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileNameOf(res.headers.get('Content-Disposition'), fallbackName);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** fetch with the access token, branch and year; one refresh and retry on a 401. */
async function authFetch(path: string, init: RequestInit & { json?: unknown }): Promise<Response> {
  let body = init.body;
  const send = () => {
    const headers = new Headers(init.headers);
    const token = tokenStore.get();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const ctx = contextStore.get();
    if (ctx && !isAuthCall(path)) { headers.set('X-Branch', ctx.branch); headers.set('X-FY', ctx.fy); }
    if (init.json !== undefined) {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(init.json);
    }
    return fetch(BASE + path, { ...init, headers, body });
  };
  let res = await send();
  // Access token expired (or the server refused it): try one refresh, then repeat the same request once.
  if (res.status === 401 && !isAuthCall(path) && (await refreshSession())) res = await send();
  return res;
}

/** Builds ?a=1&b=2 from defined, non-empty values. */
export function qs(params: Record<string, string | number | undefined | null>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** User-facing text for a failed call. A server fault carries its reference, so support can find it in the log. */
export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 403 && (e.code === 'FORBIDDEN' || e.code === 'ERROR')) return 'You do not have permission to do this.';
    if (e.status >= 500) return `Something went wrong on our side. Please try again${e.correlationId ? `, or quote reference ${e.correlationId} to support` : ''}.`;
    return e.message;
  }
  return 'Something went wrong. Check your connection and try again.';
}
