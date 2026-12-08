/**
 * Thin fetch wrapper for /api/v1. Every call sends the short-lived access token. On a 401 it swaps the refresh token
 * for a new pair once and retries; if that fails the user is signed out.
 */

const BASE = '/api/v1';
const ACCESS_KEY = 'erp.token';
const REFRESH_KEY = 'erp.refresh';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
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
  clear: () => { sessionStorage.removeItem(ACCESS_KEY); sessionStorage.removeItem(REFRESH_KEY); },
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

/** Nest error bodies carry message as a string or a list of validation messages. */
function messageOf(body: unknown, fallback: string): string {
  const m = (body as { message?: unknown } | null)?.message;
  if (Array.isArray(m)) return m.join('; ');
  if (typeof m === 'string') return m;
  return fallback;
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  let body = init.body;
  const send = () => {
    const headers = new Headers(init.headers);
    const token = tokenStore.get();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    if (init.json !== undefined) {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(init.json);
    }
    return fetch(BASE + path, { ...init, headers, body });
  };
  let res = await send();
  // Access token expired (or the server refused it): try one refresh, then repeat the same request once.
  if (res.status === 401 && !isAuthCall(path) && (await refreshSession())) res = await send();
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    if (res.status === 401 && !isAuthCall(path)) onUnauthorized();
    throw new ApiError(res.status, messageOf(data, res.statusText));
  }
  return data as T;
}

/** Builds ?a=1&b=2 from defined, non-empty values. */
export function qs(params: Record<string, string | number | undefined | null>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** User-facing text for a failed call; 409 gets the reload hint. */
export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 403) return 'You do not have permission to do this.';
    return e.message;
  }
  return 'Something went wrong. Check your connection and try again.';
}
