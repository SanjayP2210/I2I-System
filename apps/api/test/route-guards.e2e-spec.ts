import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { randomUUID } from 'crypto';
import { IS_PUBLIC, PERM } from '../src/common/auth';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

interface RouteInfo { method: string; path: string; permission?: string; isPublic: boolean }

/**
 * The only routes that may be called without a token. GET /health is for the container health check (docs/STAGING.md):
 * it answers only {status, staging}, never company data (checked below).
 */
const PUBLIC = ['GET /api/v1/health', 'GET /api/v1/health/live', 'GET /api/v1/health/ready', 'POST /api/v1/auth/login', 'POST /api/v1/auth/logout', 'POST /api/v1/auth/refresh'];
/** The only routes any signed-in user may call without a specific permission. */
const SIGNED_IN_ONLY = ['GET /api/v1/auth/devices', 'GET /api/v1/auth/me', 'GET /api/v1/my-work', 'GET /api/v1/search', 'POST /api/v1/auth/password'];

/** Every route in the running app, read from Nest's own metadata, so a new route is covered automatically. */
function discoverRoutes(t: TestApp): RouteInfo[] {
  const discovery = t.app.get(DiscoveryService);
  const scanner = t.app.get(MetadataScanner);
  const reflector = t.app.get(Reflector);
  const out: RouteInfo[] = [];
  for (const w of discovery.getControllers()) {
    if (!w.metatype || !w.instance) continue;
    const base: string = Reflect.getMetadata(PATH_METADATA, w.metatype) ?? '';
    const proto = Object.getPrototypeOf(w.instance);
    for (const name of scanner.getAllMethodNames(proto)) {
      const handler = proto[name];
      const sub: string | undefined = Reflect.getMetadata(PATH_METADATA, handler);
      if (sub === undefined) continue;
      const method = RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod];
      const path = '/' + ['api/v1', base, sub].map((p) => p.replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/');
      out.push({
        method, path,
        permission: reflector.getAllAndOverride<string>(PERM, [handler, w.metatype]),
        isPublic: !!reflector.getAllAndOverride<boolean>(IS_PUBLIC, [handler, w.metatype]),
      });
    }
  }
  return out.sort((x, y) => `${x.path} ${x.method}`.localeCompare(`${y.path} ${y.method}`));
}

/** Express' own route table, to prove discovery saw every mounted route. */
function mountedRoutes(t: TestApp): string[] {
  const stack: { route?: { path: string; methods: Record<string, boolean> } }[] = t.app.getHttpAdapter().getInstance()._router.stack;
  return stack.filter((l) => l.route).flatMap((l) => Object.keys(l.route!.methods).map((m) => `${m.toUpperCase()} ${l.route!.path}`)).sort();
}

const key = (r: RouteInfo) => `${r.method} ${r.path}`;
const fill = (path: string) => path.replace(/:[a-zA-Z]+/g, () => randomUUID());

function call(t: TestApp, r: RouteInfo, headers: Record<string, string> = {}) {
  const url = fill(r.path);
  const req = r.method === 'GET' ? t.http().get(url) : r.method === 'POST' ? t.http().post(url)
    : r.method === 'PUT' ? t.http().put(url) : r.method === 'DELETE' ? t.http().delete(url) : t.http().patch(url);
  return req.set(headers).send({});
}

describe('Route guards (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let routes: RouteInfo[];
  let probeRole: string;
  let probe: string; // token of a user whose single role's permissions the tests swap

  beforeAll(async () => {
    t = await createTestApp({ discovery: true });
    co = await makeTenant(t.prisma, 'Guard Co');
    routes = discoverRoutes(t);
    probeRole = await makeRole(t.prisma, co.id, [], { name: 'Probe' });
    probe = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [probeRole], 'probe'))).accessToken;
  });
  afterAll(() => t.close());

  const setProbePermissions = async (perms: string[]) => {
    await t.prisma.rolePermission.deleteMany({ where: { roleId: probeRole } });
    if (perms.length) await t.prisma.rolePermission.createMany({ data: perms.map((permission) => ({ tenantId: co.id, roleId: probeRole, permission })) });
  };

  it('discovers every mounted route', () => {
    expect(routes.length).toBeGreaterThan(20);
    expect(routes.map(key).sort()).toEqual(mountedRoutes(t));
  });

  it('only health, login, refresh and logout are public', () => {
    expect(routes.filter((r) => r.isPublic).map(key).sort()).toEqual(PUBLIC);
  });

  it('the public health check answers without a token and tells nothing about any company', async () => {
    const res = await t.http().get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', staging: false });
    const live = await t.http().get('/api/v1/health/live');
    expect(live.status).toBe(200);
    expect(live.body).toEqual({ status: 'ok' });
    // The test database has every migration of this build applied.
    const ready = await t.http().get('/api/v1/health/ready');
    expect([ready.status, ready.body.message]).toEqual([200, undefined]);
    expect(ready.body).toEqual({ status: 'ready' });
  });

  it('every other route names a permission, except the signed-in-only allowlist', () => {
    const missing = routes.filter((r) => !r.isPublic && !r.permission).map(key);
    expect(missing.sort()).toEqual(SIGNED_IN_ONLY);
  });

  it('every permission a route names exists in the catalog Role Master shows', async () => {
    const catalog = (await t.http().get('/api/v1/roles/catalog').set(bearer((await signIn(t, co.code, co.admin)).accessToken))).body;
    const valid = new Set(catalog.modules.flatMap((m: { key: string; resources: { key: string; actions: string[] }[] }) =>
      m.resources.flatMap((r) => r.actions.map((a) => `${m.key}.${r.key}.${a}`))));
    const unknown = routes.filter((r) => r.permission && !valid.has(r.permission)).map((r) => `${key(r)} -> ${r.permission}`);
    expect(unknown).toEqual([]);
  });

  it('every protected route returns 401 without a token, and with a malformed token', async () => {
    const wrong: string[] = [];
    for (const r of routes.filter((x) => !x.isPublic)) {
      const none = await call(t, r);
      const junk = await call(t, r, { Authorization: 'Bearer not-a-token' });
      if (none.status !== 401 || junk.status !== 401) wrong.push(`${key(r)}: ${none.status}/${junk.status}`);
    }
    expect(wrong).toEqual([]);
  });

  it('every permissioned route returns 403 to a signed-in user without that permission', async () => {
    await setProbePermissions([]);
    const wrong: string[] = [];
    for (const r of routes.filter((x) => x.permission)) {
      const res = await call(t, r, bearer(probe));
      if (res.status !== 403) wrong.push(`${key(r)}: ${res.status}`);
    }
    expect(wrong).toEqual([]);
  });

  it('every permissioned route passes the guard with exactly its permission and nothing else', async () => {
    const wrong: string[] = [];
    for (const r of routes.filter((x) => x.permission)) {
      await setProbePermissions([r.permission!]);
      const res = await call(t, r, bearer(probe));
      // Past the guard the request may still fail validation (400) or find nothing (404): that is fine here.
      if (res.status === 401 || res.status === 403) wrong.push(`${key(r)}: ${res.status}`);
    }
    expect(wrong).toEqual([]);
  });

  it('signed-in-only routes work for a user with no permissions at all', async () => {
    await setProbePermissions([]);
    for (const k of SIGNED_IN_ONLY) {
      const r = routes.find((x) => key(x) === k)!;
      // Past the guard: 200, or 400 for the empty body the probe sends to the password route.
      expect([200, 400]).toContain((await call(t, r, bearer(probe))).status);
    }
  });
});
