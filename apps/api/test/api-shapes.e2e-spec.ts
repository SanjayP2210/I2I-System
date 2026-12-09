import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * API shapes (04 API conventions, 01_DECISIONS #33): every list returns { items, total, page, pageSize }; every error
 * returns { statusCode, code, message, fieldErrors?, correlationId }, with the correlation id also in a header.
 */
describe('API shapes (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Shapes Co');
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    for (let i = 1; i <= 3; i++) {
      await t.http().post('/api/v1/masters/parties').set(bearer(admin)).send({ code: `SH-${i}`, name: `Shape Party ${i}`, type: 'CUSTOMER' });
    }
  });
  afterAll(() => t.close());

  const get = (path: string) => t.http().get(`/api/v1${path}`).set(bearer(admin));

  it.each(['/masters/parties', '/masters/items', '/masters/ledgers', '/users', '/roles', '/audit'])('%s returns the list envelope', async (path) => {
    const res = await get(path);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(['items', 'page', 'pageSize', 'total']);
    expect(Array.isArray(res.body.items)).toBe(true);
    expect(res.body.page).toBe(1);
  });

  it('pages with page and pageSize, and caps pageSize at 100', async () => {
    const p2 = await get('/masters/parties?q=Shape&page=2&pageSize=2');
    expect(p2.body).toMatchObject({ total: 3, page: 2, pageSize: 2 });
    expect(p2.body.items).toHaveLength(1);
    expect((await get('/masters/parties?pageSize=101')).status).toBe(400);
  });

  it('the 12 seeded roles fit on one page of 100, and users can be searched', async () => {
    expect((await get('/roles?pageSize=100')).body.total).toBe(12);
    const found = await get(`/users?q=${co.admin.username}`);
    expect(found.body.items.map((u: { id: string }) => u.id)).toEqual([co.admin.id]);
  });

  it('validation errors name each field', async () => {
    const res = await t.http().post('/api/v1/masters/parties').set(bearer(admin)).send({ name: 'No code', type: 'OTHER' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.fieldErrors.map((f: { field: string }) => f.field).sort()).toEqual(['code', 'type']);
    expect(res.body.correlationId).toEqual(expect.any(String));
    expect(res.headers['x-correlation-id']).toBe(res.body.correlationId);
  });

  it('nested validation errors use dotted field names', async () => {
    const { rowVersion } = (await get('/settings')).body;
    const res = await t.http().put('/api/v1/settings').set(bearer(admin)).send({ rowVersion, gsp: { provider: 1, username: 'x', enabled: true } });
    expect(res.status).toBe(400);
    expect(res.body.fieldErrors.map((f: { field: string }) => f.field)).toContain('gsp.provider');
  });

  it('a duplicate code is a 409 DUPLICATE naming the field, not a server error', async () => {
    const res = await t.http().post('/api/v1/masters/parties').set(bearer(admin)).send({ code: 'SH-1', name: 'Again', type: 'CUSTOMER' });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'DUPLICATE', fieldErrors: [{ field: 'code' }] });
  });

  it('every status has a code: 401, 403, 404, 409 and the business codes', async () => {
    expect((await t.http().get('/api/v1/masters/parties')).body).toMatchObject({ statusCode: 401, code: 'UNAUTHORIZED' });
    const nobody = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [await makeRole(t.prisma, co.id, [])], 'nobody'))).accessToken;
    expect((await t.http().get('/api/v1/masters/parties').set(bearer(nobody))).body).toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    expect((await get('/masters/parties/00000000-0000-4000-8000-000000000000')).body).toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
    const ledger = (await t.http().post('/api/v1/masters/ledgers').set(bearer(admin)).send({ code: 'SH-L', name: 'Shape Cash', group: 'ASSET' })).body;
    const stale = await t.http().put(`/api/v1/masters/ledgers/${ledger.id}`).set(bearer(admin)).send({ code: 'SH-L', name: 'Shape Cash', group: 'ASSET', rowVersion: ledger.rowVersion + 5 });
    expect(stale.body).toMatchObject({ statusCode: 409, code: 'VERSION_CONFLICT' });
    const self = await t.http().put(`/api/v1/users/${co.admin.id}`).set(bearer(admin)).send({ rowVersion: (await get(`/users/${co.admin.id}`)).body.rowVersion, isActive: false });
    expect(self.body.code).toBe('SELF_DEACTIVATION');
  });

  it('a malformed id is a 400, not a server error', async () => {
    expect((await get('/masters/parties/not-a-uuid')).status).toBe(400);
    expect((await t.http().put('/api/v1/roles/not-a-uuid').set(bearer(admin)).send({})).status).toBe(400);
  });

  it('keeps a well-formed correlation id sent by the caller, and replaces an unsafe one', async () => {
    const mine = 'support-ticket-0001';
    const res = await get('/masters/parties/00000000-0000-4000-8000-000000000000').set('X-Correlation-Id', mine);
    expect(res.body.correlationId).toBe(mine);
    const bad = await get('/masters/parties/00000000-0000-4000-8000-000000000000').set('X-Correlation-Id', '<script>');
    expect(bad.body.correlationId).not.toBe('<script>');
  });
});
