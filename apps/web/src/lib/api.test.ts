import { beforeEach, describe, expect, it, vi } from 'vitest';

// Minimal browser stand-ins for the node test environment.
const store = new Map<string, string>();
vi.stubGlobal('sessionStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});

const { api, ApiError, endSession, errorText, setUnauthorizedHandler, tokenStore } = await import('./api');

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('api() token refresh', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let signedOut: number;

  beforeEach(() => {
    store.clear();
    signedOut = 0;
    setUnauthorizedHandler(() => { signedOut++; });
    tokenStore.set({ accessToken: 'old-access', refreshToken: 'r1' });
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('on 401 swaps the refresh token once and retries with the new access token', async () => {
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (url.endsWith('/auth/refresh')) return json(200, { accessToken: 'new-access', refreshToken: 'r2' });
      const auth = new Headers(init.headers).get('Authorization');
      return auth === 'Bearer new-access' ? json(200, { ok: true }) : json(401, { message: 'Unauthorized' });
    });
    await expect(api('/masters/items')).resolves.toEqual({ ok: true });
    expect(tokenStore.get()).toBe('new-access');
    expect(tokenStore.refresh()).toBe('r2');
    expect(signedOut).toBe(0);
  });

  it('parallel 401s share one refresh (a refresh token works only once)', async () => {
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (url.endsWith('/auth/refresh')) return json(200, { accessToken: 'new-access', refreshToken: 'r2' });
      return new Headers(init.headers).get('Authorization') === 'Bearer new-access' ? json(200, {}) : json(401, {});
    });
    await Promise.all([api('/a'), api('/b'), api('/c')]);
    expect(fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/auth/refresh'))).toHaveLength(1);
  });

  it('signs out when the refresh is refused', async () => {
    fetchMock.mockImplementation(async () => json(401, { message: 'Unauthorized' }));
    await expect(api('/masters/items')).rejects.toMatchObject({ status: 401 });
    expect(signedOut).toBe(1);
  });

  it('does not refresh on 403 (signed in, but not allowed)', async () => {
    fetchMock.mockImplementation(async () => json(403, { message: 'Missing permission mst.item.view' }));
    await expect(api('/masters/items')).rejects.toMatchObject({ status: 403 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(signedOut).toBe(0);
  });

  it('a wrong password at login does not try to refresh or sign out', async () => {
    fetchMock.mockImplementation(async () => json(401, { message: 'Invalid credentials' }));
    await expect(api('/auth/login', { method: 'POST', json: {} })).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(signedOut).toBe(0);
  });

  it('sign-out tells the server to end the session and forgets both tokens', () => {
    fetchMock.mockResolvedValue(json(200, { ok: true }));
    endSession();
    expect(tokenStore.get()).toBeNull();
    expect(tokenStore.refresh()).toBeNull();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/auth/logout');
    expect(JSON.parse(init.body)).toEqual({ refreshToken: 'r1' });
  });
});

describe('api() errors', () => {
  beforeEach(() => { store.clear(); tokenStore.set({ accessToken: 'a', refreshToken: 'r' }); });

  it('reads the code, message, field errors and correlation id of the error body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(400, {
      statusCode: 400, code: 'VALIDATION_FAILED', message: 'Some fields are not valid: code',
      fieldErrors: [{ field: 'code', message: 'code must be a string' }], correlationId: 'c-123',
    })));
    const err = await api('/masters/parties', { method: 'POST', json: {} }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 400, code: 'VALIDATION_FAILED', correlationId: 'c-123', fieldErrors: [{ field: 'code', message: 'code must be a string' }] });
    expect(errorText(err)).toBe('Some fields are not valid: code');
  });

  it('a version conflict keeps its code, for the Reload offer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(409, { statusCode: 409, code: 'VERSION_CONFLICT', message: 'This record was changed by someone else.', correlationId: 'c-9' })));
    await expect(api('/settings', { method: 'PUT', json: {} })).rejects.toMatchObject({ status: 409, code: 'VERSION_CONFLICT' });
  });

  it('a server fault shows its reference, never internal details', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(500, { statusCode: 500, code: 'INTERNAL_ERROR', message: 'Something went wrong', correlationId: 'ref-42' })));
    const err = await api('/x').catch((e) => e);
    expect(errorText(err)).toContain('ref-42');
  });

  it('copes with a body that is not JSON (a proxy error page)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>Bad gateway</html>', { status: 502, statusText: 'Bad Gateway' })));
    await expect(api('/x')).rejects.toMatchObject({ status: 502, code: 'ERROR', message: 'Bad Gateway' });
  });
});

describe('api() branch and year', () => {
  let lost = 0;
  beforeEach(async () => {
    store.clear();
    lost = 0;
    const m = await import('./api');
    m.setContextLostHandler(() => { lost++; });
    tokenStore.set({ accessToken: 'a', refreshToken: 'r' });
  });

  it('sends X-Branch and X-FY once chosen, but not to sign-in calls', async () => {
    const { contextStore } = await import('./api');
    const fetchMock = vi.fn(async () => json(200, {}));
    vi.stubGlobal('fetch', fetchMock);
    await api('/masters/parties');
    expect(new Headers((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].headers).get('X-Branch')).toBeNull();
    contextStore.set({ branch: 'HO', fy: '2627' });
    await api('/masters/parties');
    const h = new Headers((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].headers);
    expect([h.get('X-Branch'), h.get('X-FY')]).toEqual(['HO', '2627']);
    await api('/auth/login', { method: 'POST', json: {} });
    expect(new Headers((fetchMock.mock.calls[2] as unknown as [string, RequestInit])[1].headers).get('X-Branch')).toBeNull();
  });

  it('forgets a branch the server refuses and asks the user to choose again', async () => {
    const { contextStore } = await import('./api');
    contextStore.set({ branch: 'WKS', fy: '2627' });
    vi.stubGlobal('fetch', vi.fn(async () => json(403, { statusCode: 403, code: 'BRANCH_NOT_ALLOWED', message: 'You do not work in branch WKS', correlationId: 'c' })));
    const err = (await api('/masters/parties').catch((e: unknown) => e)) as InstanceType<typeof ApiError>;
    expect(err.code).toBe('BRANCH_NOT_ALLOWED');
    expect(contextStore.get()).toBeNull();
    expect(lost).toBe(1);
    expect(errorText(err)).toBe('You do not work in branch WKS');
  });

  it('shows the server\'s reason for a 403 that is not a missing permission (no branch at sign-in)', () => {
    expect(errorText(new ApiError(403, 'You are not set up to work in any branch.', 'NO_BRANCH'))).toMatch(/any branch/);
    expect(errorText(new ApiError(403, 'Missing permission mst.item.view', 'FORBIDDEN'))).toBe('You do not have permission to do this.');
  });

  it('signing out forgets the branch and year too', async () => {
    const { contextStore } = await import('./api');
    contextStore.set({ branch: 'HO', fy: '2627' });
    tokenStore.clear();
    expect(contextStore.get()).toBeNull();
  });
});
