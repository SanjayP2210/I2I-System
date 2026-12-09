import { randomBytes } from 'crypto';
import { bearer, createTestApp, makeTenant, signIn, TestApp, TestTenant } from './helpers';

const invented = () => randomBytes(12).toString('base64url');

/**
 * Tenant A's admin (every permission) must never read or change tenant B's rows, whatever id they send.
 * "Not found" (404) is the expected answer: the API must not even confirm that another tenant's row exists.
 */
describe('Tenant isolation (e2e)', () => {
  let t: TestApp;
  let A: TestTenant;
  let B: TestTenant;
  let a: string; // tenant A admin token
  let b: string; // tenant B admin token
  const bIds: Record<string, string> = {};

  beforeAll(async () => {
    t = await createTestApp();
    A = await makeTenant(t.prisma, 'Alpha Works');
    B = await makeTenant(t.prisma, 'Beta Works');
    a = (await signIn(t, A.code, A.admin)).accessToken;
    b = (await signIn(t, B.code, B.admin)).accessToken;

    // Tenant B creates one of everything through the API (so B's audit log has entries too).
    const post = async (path: string, body: object) => {
      const res = await t.http().post(`/api/v1${path}`).set(bearer(b)).send(body);
      if (res.status !== 201) throw new Error(`setup ${path}: ${res.status} ${JSON.stringify(res.body)}`);
      return res.body.id as string;
    };
    bIds.party = await post('/masters/parties', { code: 'BP1', name: 'Beta Customer', type: 'CUSTOMER' });
    bIds.item = await post('/masters/items', { code: 'BI1', name: 'Beta Bolt', purchaseRate: 7, uomId: B.uomId });
    bIds.ledger = await post('/masters/ledgers', { code: 'BL1', name: 'Beta Cash', group: 'ASSET' });
    bIds.role = await post('/roles', { name: 'Beta Clerk', permissions: ['mst.item.view'] });
    bIds.user = await post('/users', { username: 'betaclerk', fullName: 'Beta Clerk', password: invented(), roleIds: [bIds.role], branchIds: [B.branchId] });
  });
  afterAll(() => t.close());

  describe.each([
    ['parties', 'party', { code: 'BP1', name: 'Taken over', type: 'CUSTOMER' }],
    ['items', 'item', { code: 'BI1', name: 'Taken over' }],
    ['ledgers', 'ledger', { code: 'BL1', name: 'Taken over', group: 'ASSET' }],
  ])('masters/%s', (path, key, body) => {
    it(`tenant A cannot see tenant B's ${key} in lists or search`, async () => {
      const all = await t.http().get(`/api/v1/masters/${path}?pageSize=100`).set(bearer(a));
      expect(all.status).toBe(200);
      expect(all.body.items.every((r: { tenantId: string }) => r.tenantId === A.id)).toBe(true);
      const search = await t.http().get(`/api/v1/masters/${path}?q=Beta`).set(bearer(a));
      expect(search.body.total).toBe(0);
    });

    it(`tenant A gets 404 reading tenant B's ${key} by id`, async () => {
      expect((await t.http().get(`/api/v1/masters/${path}/${bIds[key]}`).set(bearer(a))).status).toBe(404);
    });

    it(`tenant A gets 404 editing tenant B's ${key}, and the row is unchanged`, async () => {
      // A valid body (an item needs a unit), so the refusal is the tenant check, not validation.
      const res = await t.http().put(`/api/v1/masters/${path}/${bIds[key]}`).set(bearer(a)).send({ ...body, ...(path === 'items' ? { uomId: A.uomId } : {}), rowVersion: 1 });
      expect(res.status).toBe(404);
      const own = await t.http().get(`/api/v1/masters/${path}/${bIds[key]}`).set(bearer(b));
      expect(own.status).toBe(200);
      expect(own.body.name).not.toBe('Taken over');
      expect(own.body.rowVersion).toBe(1);
    });
  });

  it("tenant A's user list never includes tenant B's users, and editing one is 404", async () => {
    const list = await t.http().get('/api/v1/users?pageSize=100').set(bearer(a));
    expect(list.status).toBe(200);
    expect(list.body.items.map((u: { id: string }) => u.id)).not.toContain(bIds.user);
    expect(list.body.items.map((u: { id: string }) => u.id)).not.toContain(B.admin.id);
    expect((await t.http().get(`/api/v1/users/${bIds.user}`).set(bearer(a))).status).toBe(404);
    const edit = await t.http().put(`/api/v1/users/${bIds.user}`).set(bearer(a)).send({ rowVersion: 1, fullName: 'Taken over', isActive: false });
    expect(edit.status).toBe(404);
    const after = await t.prisma.user.findUniqueOrThrow({ where: { id: bIds.user } });
    expect(after.isActive).toBe(true);
    expect(after.fullName).toBe('Beta Clerk');
  });

  it("tenant A's role list never includes tenant B's roles, and editing or deleting one is 404", async () => {
    const list = await t.http().get('/api/v1/roles?pageSize=100').set(bearer(a));
    const ids = list.body.items.map((r: { id: string }) => r.id);
    expect((await t.http().get(`/api/v1/roles/${bIds.role}`).set(bearer(a))).status).toBe(404);
    expect(ids).not.toContain(bIds.role);
    expect(ids).not.toContain(B.adminRoleId);
    const edit = await t.http().put(`/api/v1/roles/${bIds.role}`).set(bearer(a)).send({ rowVersion: 1, name: 'Taken over', permissions: [] });
    expect(edit.status).toBe(404);
    expect((await t.http().delete(`/api/v1/roles/${bIds.role}`).set(bearer(a))).status).toBe(404);
    expect(await t.prisma.role.count({ where: { id: bIds.role, name: 'Beta Clerk' } })).toBe(1);
  });

  it("tenant A cannot give its users tenant B's roles (including B's Admin), on create or edit", async () => {
    const create = await t.http().post('/api/v1/users').set(bearer(a))
      .send({ username: 'crossuser', fullName: 'Cross User', password: invented(), roleIds: [B.adminRoleId], branchIds: [A.branchId] });
    expect(create.status).toBe(404);

    const me = (await t.http().get(`/api/v1/users/${A.admin.id}`).set(bearer(a))).body;
    const edit = await t.http().put(`/api/v1/users/${A.admin.id}`).set(bearer(a)).send({ rowVersion: me.rowVersion, roleIds: [A.adminRoleId, B.adminRoleId] });
    expect(edit.status).toBe(404);
    const links = await t.prisma.userRole.findMany({ where: { userId: A.admin.id } });
    expect(links.map((l) => l.roleId)).toEqual([A.adminRoleId]);
  });

  it("tenant A cannot give its users tenant B's branches, on create or edit, nor work in one", async () => {
    const create = await t.http().post('/api/v1/users').set(bearer(a))
      .send({ username: 'crossbranch', fullName: 'Cross Branch', password: invented(), roleIds: [A.roles.sales], branchIds: [B.branchId] });
    expect(create.status).toBe(404);
    const me = (await t.http().get(`/api/v1/users/${A.admin.id}`).set(bearer(a))).body;
    const edit = await t.http().put(`/api/v1/users/${A.admin.id}`).set(bearer(a)).send({ rowVersion: me.rowVersion, branchIds: [A.branchId, B.branchId] });
    expect(edit.status).toBe(404);
    expect((await t.prisma.userBranch.findMany({ where: { userId: A.admin.id } })).map((l) => l.branchId)).toEqual([A.branchId]);
    // Both companies have a branch coded HO: the header names A's own, never B's.
    const res = await t.http().get('/api/v1/auth/me').set(bearer(a)).set('X-Branch', 'HO');
    expect(res.body.context.branch.id).toBe(A.branchId);
  });

  it("tenant A's audit log never shows tenant B's entries", async () => {
    const all = await t.http().get('/api/v1/audit?pageSize=100').set(bearer(a));
    expect(all.status).toBe(200);
    expect(all.body.items.every((r: { tenantId: string }) => r.tenantId === A.id)).toBe(true);
    for (const id of Object.values(bIds)) {
      const one = await t.http().get(`/api/v1/audit?entityId=${id}`).set(bearer(a));
      expect(one.body.total).toBe(0);
    }
    // B does see its own entries, so the filter above is meaningful.
    expect((await t.http().get(`/api/v1/audit?entityId=${bIds.party}`).set(bearer(b))).body.total).toBeGreaterThan(0);
  });

  it("tenant A changing its settings does not touch tenant B's settings", async () => {
    const before = (await t.http().get('/api/v1/settings').set(bearer(b))).body;
    const own = (await t.http().get('/api/v1/settings').set(bearer(a))).body;
    const res = await t.http().put('/api/v1/settings').set(bearer(a))
      .send({ rowVersion: own.rowVersion, challanRequiredBeforeInvoice: !before.challanRequiredBeforeInvoice, stockValuation: 'FIFO', numberPatterns: { INV: 'AL/{FY}/{N:4}' } });
    expect(res.status).toBe(200);
    expect((await t.http().get('/api/v1/settings').set(bearer(b))).body).toEqual(before);
  });

  it("tenant B's username does not sign in under tenant A's company code", async () => {
    const res = await t.http().post('/api/v1/auth/login').send({ tenant: A.code, username: B.admin.username, password: B.admin.password });
    expect(res.status).toBe(401);
  });

  it('a tenant id in a request body is ignored: rows are always created in the caller\'s tenant', async () => {
    const res = await t.http().post('/api/v1/masters/parties').set(bearer(a)).send({ code: 'AP-X', name: 'Alpha Customer', type: 'CUSTOMER', tenantId: B.id });
    expect(res.status).toBe(201);
    expect(res.body.tenantId).toBe(A.id);
  });
});
