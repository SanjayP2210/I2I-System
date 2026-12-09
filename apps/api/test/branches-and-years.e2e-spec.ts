import { bearer, createTestApp, makeTenant, signIn, TestApp, TestTenant } from './helpers';

/** Branch and Financial Year masters: rules, optimistic locking, audit and tenant isolation. */
describe('Branches and financial years (e2e)', () => {
  let t: TestApp;
  let A: TestTenant;
  let B: TestTenant;
  let a: string;
  let b: string;

  beforeAll(async () => {
    t = await createTestApp();
    A = await makeTenant(t.prisma, 'Branch Alpha');
    B = await makeTenant(t.prisma, 'Branch Beta');
    a = (await signIn(t, A.code, A.admin)).accessToken;
    b = (await signIn(t, B.code, B.admin)).accessToken;
  });
  afterAll(() => t.close());

  const req = (token: string) => ({
    get: (p: string) => t.http().get(`/api/v1${p}`).set(bearer(token)),
    post: (p: string, body: object) => t.http().post(`/api/v1${p}`).set(bearer(token)).send(body),
    put: (p: string, body: object) => t.http().put(`/api/v1${p}`).set(bearer(token)).send(body),
  });

  describe('branches', () => {
    it('creates a branch (code upper-cased, state code from the GSTIN); the creator may work in it; it is audited', async () => {
      const res = await req(a).post('/branches', { code: 'pune', name: 'Pune Works', gstin: '27abcde1234f1z5' });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ code: 'PUNE', gstin: '27ABCDE1234F1Z5', stateCode: '27', isActive: true });
      expect(await t.prisma.userBranch.count({ where: { userId: A.admin.id, branchId: res.body.id } })).toBe(1);
      expect(await t.prisma.auditLog.count({ where: { tenantId: A.id, entity: 'branch', entityId: res.body.id, action: 'CREATE' } })).toBe(1);
    });

    it('refuses a duplicate code, a bad code, a state code that contradicts the GSTIN', async () => {
      expect((await req(a).post('/branches', { code: 'HO', name: 'Again' })).body.code).toBe('DUPLICATE');
      expect((await req(a).post('/branches', { code: 'HEAD OFFICE', name: 'X' })).body.code).toBe('VALIDATION_FAILED');
      const gujarat = await t.prisma.state.findFirstOrThrow({ where: { tenantId: A.id, code: 'GJ' } });
      expect((await req(a).post('/branches', { code: 'SUR', name: 'Surat', gstin: '27ABCDE1234F1Z5', stateId: gujarat.id })).body.code).toBe('STATE_CODE_MISMATCH');
      const surat = await req(a).post('/branches', { code: 'SUR', name: 'Surat', stateId: gujarat.id });
      expect(surat.body).toMatchObject({ stateCode: '24', state: { code: 'GJ', gstStateCode: '24' } });
      const foreign = await t.prisma.state.findFirstOrThrow({ where: { tenantId: B.id, code: 'GJ' } });
      expect((await req(a).post('/branches', { code: 'SUR2', name: 'X', stateId: foreign.id })).status).toBe(404);
    });

    it('never changes a code; a stale save gets 409', async () => {
      const ho = (await req(a).get(`/branches/${A.branchId}`)).body;
      expect((await req(a).put(`/branches/${A.branchId}`, { ...ho, code: 'HQ' })).body.code).toBe('CODE_FIXED');
      const ok = await req(a).put(`/branches/${A.branchId}`, { code: 'HO', name: 'Head Office', address: 'Sample Road 1', rowVersion: ho.rowVersion });
      expect(ok.status).toBe(200);
      expect((await req(a).put(`/branches/${A.branchId}`, { code: 'HO', name: 'Stale', rowVersion: ho.rowVersion })).status).toBe(409);
    });

    it('keeps at least one active branch', async () => {
      const solo = await makeTenant(t.prisma, 'Solo Branch');
      const s = (await signIn(t, solo.code, solo.admin)).accessToken;
      const ho = (await req(s).get(`/branches/${solo.branchId}`)).body;
      const res = await req(s).put(`/branches/${solo.branchId}`, { code: 'HO', name: ho.name, isActive: false, rowVersion: ho.rowVersion });
      expect(res.body.code).toBe('LAST_BRANCH');
    });

    it('tenant isolation: A never sees or changes B\'s branches', async () => {
      const list = (await req(a).get('/branches?pageSize=100')).body;
      expect(list.items.map((x: { id: string }) => x.id)).not.toContain(B.branchId);
      expect((await req(a).get(`/branches/${B.branchId}`)).status).toBe(404);
      expect((await req(a).put(`/branches/${B.branchId}`, { code: 'HO', name: 'Taken over', rowVersion: 1 })).status).toBe(404);
      expect((await req(b).get(`/branches/${B.branchId}`)).body.name).toBe('Head Office');
    });
  });

  describe('financial years', () => {
    it('creates a year from 1 April to 31 March with the matching code', async () => {
      const res = await req(a).post('/financial-years', { code: '2728', startDate: '2027-04-01', endDate: '2028-03-31' });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ code: '2728', isOpen: true, isCurrent: false });
      expect((await req(a).post('/financial-years', { code: '2728', startDate: '2027-04-01', endDate: '2028-03-31' })).body.code).toBe('DUPLICATE');
      expect((await req(a).post('/financial-years', { code: '2829', startDate: '2028-01-01', endDate: '2028-12-31' })).body.code).toBe('FY_INVALID');
    });

    it('keeps exactly one current year, and it must be open', async () => {
      const years = (await req(a).get('/financial-years')).body.items as { id: string; code: string; rowVersion: number; isCurrent: boolean }[];
      const y2627 = years.find((y) => y.code === '2627')!;
      const y2728 = years.find((y) => y.code === '2728')!;
      expect((await req(a).put(`/financial-years/${y2627.id}`, { isOpen: false, rowVersion: y2627.rowVersion })).body.code).toBe('FY_CLOSED');
      expect((await req(a).put(`/financial-years/${y2627.id}`, { isCurrent: false, rowVersion: y2627.rowVersion })).body.code).toBe('FY_CURRENT_REQUIRED');
      expect((await req(a).put(`/financial-years/${y2728.id}`, { isCurrent: true, rowVersion: y2728.rowVersion })).status).toBe(200);
      const after = (await req(a).get('/financial-years')).body.items as { code: string; isCurrent: boolean }[];
      expect(after.filter((y) => y.isCurrent).map((y) => y.code)).toEqual(['2728']);
      // The old year can now be closed: it takes no new documents.
      const old = (await req(a).get(`/financial-years/${y2627.id}`)).body;
      expect((await req(a).put(`/financial-years/${y2627.id}`, { isOpen: false, rowVersion: old.rowVersion })).body.isOpen).toBe(false);
    });

    it('tenant isolation: A never sees or changes B\'s years', async () => {
      const bYear = await t.prisma.financialYear.findFirstOrThrow({ where: { tenantId: B.id } });
      expect((await req(a).get('/financial-years')).body.items.map((y: { id: string }) => y.id)).not.toContain(bYear.id);
      expect((await req(a).get(`/financial-years/${bYear.id}`)).status).toBe(404);
      expect((await req(a).put(`/financial-years/${bYear.id}`, { isOpen: false, rowVersion: bYear.rowVersion })).status).toBe(404);
      expect((await t.prisma.financialYear.findUniqueOrThrow({ where: { id: bYear.id } })).isOpen).toBe(true);
    });
  });
});
