import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant, TestUser } from './helpers';

/**
 * Branch and financial year of a request (01_DECISIONS #36): chosen at login from the user's branches
 * (sys_user_branch) and the company's years, sent as X-Branch and X-FY, and checked on every request.
 */
describe('Branch scope (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let works: string;          // second branch, code WKS
  let clerk: TestUser;        // works only at HO
  let clerkToken: string;
  let admin: string;

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Scope Co');
    works = (await t.prisma.branch.create({ data: { tenantId: co.id, code: 'WKS', name: 'Works' } })).id;
    await t.prisma.financialYear.create({ data: { tenantId: co.id, code: '2526', startDate: new Date('2025-04-01'), endDate: new Date('2026-03-31'), isOpen: false } });
    const role = await makeRole(t.prisma, co.id, ['mst.party.view']);
    clerk = await makeUser(t.prisma, co.id, [role], 'clerk', [co.branchId]);
    clerkToken = (await signIn(t, co.code, clerk)).accessToken;
    admin = (await signIn(t, co.code, co.admin)).accessToken;
  });
  afterAll(() => t.close());

  const parties = (token: string, headers: Record<string, string>) => t.http().get('/api/v1/masters/parties').set(bearer(token)).set(headers);

  it('login offers only the user\'s branches, and the company\'s years with the current one first', async () => {
    const res = await t.http().post('/api/v1/auth/login').send({ tenant: co.code, username: clerk.username, password: clerk.password });
    expect(res.status).toBe(200);
    expect(res.body.branches.map((b: { code: string }) => b.code)).toEqual(['HO']);
    expect(res.body.financialYears.map((y: { code: string; isCurrent: boolean; isOpen: boolean }) => [y.code, y.isCurrent, y.isOpen]))
      .toEqual([['2627', true, true], ['2526', false, false]]);
  });

  it('a user who works in no branch cannot sign in', async () => {
    const nobody = await makeUser(t.prisma, co.id, [co.roles.sales], 'nobranch', []);
    const res = await t.http().post('/api/v1/auth/login').send({ tenant: co.code, username: nobody.username, password: nobody.password });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NO_BRANCH');
  });

  it('accepts the user\'s own branch and a company year, and reports them in /auth/me', async () => {
    expect((await parties(clerkToken, { 'X-Branch': 'HO', 'X-FY': '2627' })).status).toBe(200);
    const me = await t.http().get('/api/v1/auth/me').set(bearer(clerkToken)).set({ 'X-Branch': 'ho', 'X-FY': '2627' });
    expect(me.body.context).toMatchObject({ branch: { id: co.branchId, code: 'HO' }, fy: { code: '2627', isOpen: true } });
  });

  it('refuses a branch the user does not work in, on any route', async () => {
    for (const path of ['/masters/parties', '/auth/me']) {
      const res = await t.http().get(`/api/v1${path}`).set(bearer(clerkToken)).set('X-Branch', 'WKS');
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('BRANCH_NOT_ALLOWED');
    }
    expect((await parties(clerkToken, { 'X-Branch': 'NOPE' })).body.code).toBe('BRANCH_NOT_ALLOWED');
  });

  it('refuses an unknown or inactive year; a closed year may be chosen to read, but numbers refuse it', async () => {
    expect((await parties(clerkToken, { 'X-FY': '3031' })).body.code).toBe('FY_NOT_FOUND');
    const me = await t.http().get('/api/v1/auth/me').set(bearer(clerkToken)).set({ 'X-Branch': 'HO', 'X-FY': '2526' });
    expect(me.body.context.fy).toMatchObject({ code: '2526', isOpen: false });
    await t.prisma.financialYear.updateMany({ where: { tenantId: co.id, code: '2526' }, data: { isActive: false } });
    expect((await parties(clerkToken, { 'X-FY': '2526' })).body.code).toBe('FY_NOT_FOUND');
  });

  it('a branch given or taken away in User Master applies on the very next request', async () => {
    const user = () => t.http().get(`/api/v1/users/${clerk.id}`).set(bearer(admin));
    const give = await t.http().put(`/api/v1/users/${clerk.id}`).set(bearer(admin)).send({ rowVersion: (await user()).body.rowVersion, branchIds: [co.branchId, works] });
    expect(give.status).toBe(200);
    expect(give.body.branches.map((b: { branch: { code: string } }) => b.branch.code).sort()).toEqual(['HO', 'WKS']);
    expect((await parties(clerkToken, { 'X-Branch': 'WKS' })).status).toBe(200);

    const take = await t.http().put(`/api/v1/users/${clerk.id}`).set(bearer(admin)).send({ rowVersion: (await user()).body.rowVersion, branchIds: [co.branchId] });
    expect(take.status).toBe(200);
    expect((await parties(clerkToken, { 'X-Branch': 'WKS' })).status).toBe(403);
  });

  it('a deactivated branch is no longer anyone\'s to work in', async () => {
    const shut = await t.prisma.branch.create({ data: { tenantId: co.id, code: 'DEP', name: 'Depot' } });
    const u = await makeUser(t.prisma, co.id, [co.roles.sales], 'depot', [co.branchId, shut.id]);
    const token = (await signIn(t, co.code, u)).accessToken;
    expect((await t.http().get('/api/v1/auth/me').set(bearer(token)).set('X-Branch', 'DEP')).status).toBe(200);
    await t.prisma.branch.update({ where: { id: shut.id }, data: { isActive: false } });
    expect((await t.http().get('/api/v1/auth/me').set(bearer(token)).set('X-Branch', 'DEP')).status).toBe(403);
  });

  it('a user must keep at least one branch', async () => {
    const r = await t.http().get(`/api/v1/users/${clerk.id}`).set(bearer(admin));
    const res = await t.http().put(`/api/v1/users/${clerk.id}`).set(bearer(admin)).send({ rowVersion: r.body.rowVersion, branchIds: [] });
    expect(res.status).toBe(400);
    expect(res.body.fieldErrors[0].field).toBe('branchIds');
  });
});
