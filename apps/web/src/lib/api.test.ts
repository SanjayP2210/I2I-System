import { beforeEach, describe, expect, it, vi } from 'vitest';

// Minimal browser stand-ins for the node test environment.
const store = new Map<string, string>();
vi.stubGlobal('sessionStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});

const { api, endSession, setUnauthorizedHandler, tokenStore } = await import('./api');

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
