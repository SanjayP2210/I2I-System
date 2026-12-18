import * as ExcelJS from 'exceljs';
import { ALL_PERMISSIONS, HIDEABLE_FIELDS } from '@erp/shared';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { DiscoveryService, MetadataScanner } from '@nestjs/core';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';
import { checkPlans, CI_SCALE, makeSampleCompany, seedLargeSample } from '../src/perf/large-sample';

/** 6f hardening: headers, body errors, rate limits, uploads, session end, hidden fields in every export, query plans. */
describe('Hardening (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let adminToken: string;
  const ctx = (c: TestTenant) => ({ 'X-Branch': c.branchCode, 'X-FY': c.fyCode });

  beforeAll(async () => {
    t = await createTestApp({ discovery: true });
    co = await makeTenant(t.prisma, 'Harden Co');
    adminToken = (await signIn(t, co.code, co.admin)).accessToken;
  });
  afterAll(() => t.close());

  it('API answers carry the safety headers and no X-Powered-By', async () => {
    const res = await t.http().get('/api/v1/auth/me').set(bearer(adminToken));
    expect(res.status).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('a broken or oversized body is refused in the standard error body, never the parser text', async () => {
    const bad = await t.http().post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{"tenant": ');
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ statusCode: 400, code: 'BAD_JSON', message: 'The request body is not valid JSON' });
    expect(bad.body.correlationId).toEqual(expect.any(String));
    expect(JSON.stringify(bad.body)).not.toMatch(/Unexpected|SyntaxError|at JSON|node_modules/);
    const big = await t.http().post('/api/v1/auth/login').set('Content-Type', 'application/json').send(JSON.stringify({ tenant: 'x', username: 'y', password: 'z'.repeat(2 * 1024 * 1024) }));
    expect([big.status, big.body.code]).toEqual([413, 'PAYLOAD_TOO_LARGE']);
  });

  it('an unknown error leaks no stack, SQL or path: only a reference', async () => {
    const res = await t.http().get('/api/v1/masters/parties/not-a-uuid').set(bearer(adminToken));
    expect(res.status).toBeLessThan(500);
    expect(JSON.stringify(res.body)).not.toMatch(/prisma|SELECT|\.ts:|node_modules|stack/i);
  });

  it('the request rate limit refuses the 31st sign-in call in a minute with 429 RATE_LIMITED', async () => {
    process.env.RATE_LIMIT = 'on';
    try {
      const codes: number[] = [];
      for (let i = 0; i < 31; i++) codes.push((await t.http().post('/api/v1/auth/refresh').send({ refreshToken: `unknown-${i}` })).status);
      expect(codes.slice(0, 30).every((c) => c === 401)).toBe(true);
      const last = await t.http().post('/api/v1/auth/refresh').send({ refreshToken: 'unknown-last' });
      expect([last.status, last.body.code]).toEqual([429, 'RATE_LIMITED']);
      expect(Number(last.headers['retry-after'])).toBeGreaterThan(0);
    } finally {
      process.env.RATE_LIMIT = 'off';
    }
  });

  it('uploads: a file renamed to .xlsx, a wrong extension and an empty file are refused', async () => {
    const up = (name: string, body: Buffer) => t.http().post('/api/v1/import/items?dryRun=true').set(bearer(adminToken)).attach('file', body, name);
    const renamed = await up('items.xlsx', Buffer.from('code,name\nA,B\n'));
    expect([renamed.status, renamed.body.code]).toEqual([415, 'FILE_TYPE']);
    const exe = await up('items.exe', Buffer.from('MZ....'));
    expect([exe.status, exe.body.code]).toEqual([415, 'FILE_TYPE']);
    const empty = await up('items.xlsx', Buffer.alloc(0));
    expect(empty.status).toBe(400);
  });

  it('a session ends SESSION_MAX_DAYS after its sign-in, however often it was refreshed', async () => {
    const s = await signIn(t, co.code, co.admin);
    const first = await t.http().post('/api/v1/auth/refresh').send({ refreshToken: s.refreshToken });
    expect(first.status).toBe(200);
    // Sign-in 91 days ago (default cap 90).
    await t.prisma.userDevice.updateMany({ where: { userId: co.admin.id, revokedAt: null }, data: { createdAt: new Date(Date.now() - 91 * 86_400_000) } });
    const late = await t.http().post('/api/v1/auth/refresh').send({ refreshToken: first.body.refreshToken });
    expect([late.status, late.body.code]).toEqual([401, 'SESSION_EXPIRED']);
    adminToken = (await signIn(t, co.code, co.admin)).accessToken;
  });

  it('every export, for a role hiding every hideable field: no server error and no hidden value in the file', async () => {
    const SENTINEL = 7777.77;
    const item = await t.http().post('/api/v1/masters/items').set(bearer(adminToken)).send({ code: 'HID-1', name: 'Hidden rate item', uomId: co.uomId, purchaseRate: SENTINEL, salesRate: 10 });
    expect(item.status).toBe(201);
    const role = await makeRole(t.prisma, co.id, [...ALL_PERMISSIONS], { name: 'Everything but hidden', hidden: [...HIDEABLE_FIELDS] });
    const user = await makeUser(t.prisma, co.id, [role], 'hider', [co.branchId]);
    const token = (await signIn(t, co.code, user)).accessToken;
    const discovery = t.app.get(DiscoveryService), scanner = t.app.get(MetadataScanner);
    const exports: string[] = [];
    for (const w of discovery.getControllers()) {
      if (!w.metatype || !w.instance) continue;
      const base: string = Reflect.getMetadata(PATH_METADATA, w.metatype) ?? '';
      const proto = Object.getPrototypeOf(w.instance);
      for (const name of scanner.getAllMethodNames(proto)) {
        const sub: string | undefined = Reflect.getMetadata(PATH_METADATA, proto[name]);
        if (sub === undefined || Reflect.getMetadata(METHOD_METADATA, proto[name]) !== RequestMethod.GET) continue;
        const path = '/' + ['api/v1', base, sub].map((p) => p.replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/');
        if (/\/export$/.test(path) && !path.includes(':')) exports.push(path);
      }
    }
    expect(exports.length).toBeGreaterThan(30);
    const failures: string[] = [];
    for (const path of exports) {
      const res = await t.http().get(path).set({ ...bearer(token), ...ctx(co) }).buffer(true).parse((r, cb) => { const b: Buffer[] = []; r.on('data', (d: Buffer) => b.push(d)); r.on('end', () => cb(null, Buffer.concat(b))); });
      if (res.status >= 500) { failures.push(`${path}: ${res.status}`); continue; }
      if (res.status !== 200 || !String(res.headers['content-type']).includes('spreadsheetml')) continue;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(res.body as never);
      wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((c) => { if (Number(c.value) === SENTINEL) failures.push(`${path}: hidden value in ${ws.name}!${c.address}`); })));
    }
    expect(failures).toEqual([]);
  });

  it('query plans on a large sample: the slowest lists and reports use an index, not a full read', async () => {
    const c = await makeSampleCompany(t.prisma, `PLN${Date.now().toString(36).slice(-5).toUpperCase()}`, CI_SCALE.parties);
    await seedLargeSample(t.prisma, c, CI_SCALE);
    const plans = await checkPlans(t.prisma, c);
    // The party list is small at CI scale (the planner may read it whole); the large tables must not be.
    const large = plans.filter((p) => p.table !== 'mst_party');
    expect(large.filter((p) => p.seqScan).map((p) => `${p.name}: ${p.plan}`)).toEqual([]);
  }, 300_000);
});
