import { NumberingService } from '../src/numbering/numbering.service';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Number Series page (/admin/numbering, 06_FLOWS "Number series"): series per document type, branch (invoices: GSTIN)
 * and financial year; pattern, padding and restart rule; a preview of the next number; a series that has issued
 * numbers keeps its pattern (gap-free); tenant isolation and stale saves.
 */
describe('Number Series page (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let numbers: NumberingService;
  let works: string;
  const GSTIN = '27AAAAA0000A1Z5'; // invented sample

  const api = (token = admin) => ({
    get: (path: string) => t.http().get(`/api/v1/numbering/series${path}`).set(bearer(token)),
    post: (body: object) => t.http().post('/api/v1/numbering/series').set(bearer(token)).send(body),
    put: (id: string, body: object) => t.http().put(`/api/v1/numbering/series/${id}`).set(bearer(token)).send(body),
  });
  const ctx = (branchId: string, fyCode = '2627') => ({ tenantId: co.id, branchId, fyCode });

  beforeAll(async () => {
    t = await createTestApp();
    numbers = t.app.get(NumberingService);
    co = await makeTenant(t.prisma, 'Series Co');
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { gstin: GSTIN } });
    works = (await t.prisma.branch.create({ data: { tenantId: co.id, code: 'WKS', name: 'Works', gstin: GSTIN } })).id;
    await t.prisma.financialYear.create({ data: { tenantId: co.id, code: '2728', startDate: new Date('2027-04-01'), endDate: new Date('2028-03-31') } });
    admin = (await signIn(t, co.code, co.admin)).accessToken;
  });
  afterAll(() => t.close());

  it('lists every series of the year: one per branch, and one per GSTIN for invoices, with the next number', async () => {
    const res = await api().get('?fyCode=2627&pageSize=100');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, pageSize: 100 });
    const qt = res.body.items.filter((s: { docType: string }) => s.docType === 'QT');
    expect(qt.map((s: { branchCodes: string[] }) => s.branchCodes)).toEqual([['HO'], ['WKS']]);
    expect(qt[0]).toMatchObject({ id: null, scope: 'BRANCH', prefix: '{T}/{B}/QT/{N}/{FY}', padding: 5, restartRule: 'FY', issued: 0, nextNumber: `${co.code}/HO/QT/00001/2627`, locked: false });
    const inv = res.body.items.filter((s: { docType: string }) => s.docType === 'INV');
    expect(inv).toHaveLength(1);
    expect(inv[0]).toMatchObject({ scope: 'GSTIN', gstin: GSTIN, branchCodes: ['HO', 'WKS'], nextNumber: 'INV/2627/0001' });
  });

  it('creates a series with its own pattern, padding and first number; documents then use it', async () => {
    const res = await api().post({ docType: 'PROD', fyCode: '2627', branchId: co.branchId, pattern: '{B}/PR/{FY}/{N}', padding: 3, restartRule: 'FY', startNo: 41 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ pattern: '{B}/PR/{FY}/{N:3}', nextNo: 41, nextNumber: 'HO/PR/2627/041', locked: false });
    expect(await numbers.next(ctx(co.branchId), 'PROD')).toBe('HO/PR/2627/041');
    const after = await api().get(`/${res.body.id}`);
    expect(after.body).toMatchObject({ issued: 1, lastNumber: 'HO/PR/2627/041', nextNumber: 'HO/PR/2627/042', locked: true });
    const audit = await t.prisma.auditLog.findFirst({ where: { tenantId: co.id, entity: 'number_series', entityId: res.body.id, action: 'CREATE' } });
    expect(audit).not.toBeNull();
  });

  it('refuses invalid patterns with a field error', async () => {
    for (const [pattern, why] of [['{T}/QT/{FY}', /running number/], ['{T}/QT/{N:4}/{FY}', /running number/], ['{T}/QT/{N}', /\{FY\}/]] as const) {
      const res = await api().post({ docType: 'QT', fyCode: '2627', branchId: co.branchId, pattern, padding: 4, restartRule: 'FY' });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'PATTERN_INVALID', fieldErrors: [{ field: 'pattern' }] });
      expect(res.body.message).toMatch(why);
    }
  });

  it('a series that has issued numbers keeps its pattern, padding and next number; the restart rule may change', async () => {
    await numbers.next(ctx(co.branchId), 'IND');
    const s = (await api().get(`?fyCode=2627&docType=IND&branchId=${co.branchId}`)).body.items[0];
    expect(s).toMatchObject({ issued: 1, locked: true });
    const body = { pattern: s.prefix, padding: s.padding, restartRule: 'FY', rowVersion: s.rowVersion };
    for (const change of [{ pattern: 'IN/{FY}/{N}' }, { padding: 6 }, { startNo: 1 }, { startNo: 5 }]) {
      const res = await api().put(s.id, { ...body, ...change });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('SERIES_IN_USE');
      expect(res.body.message).toMatch(/already issued 1 number \(last .*\/IND\/00001\/2627\).*gap-free/);
    }
    const ok = await api().put(s.id, { ...body, restartRule: 'CONTINUE' });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ restartRule: 'CONTINUE', pattern: s.pattern, nextNo: 2 });
    expect(await numbers.next(ctx(co.branchId), 'IND')).toBe(`${co.code}/HO/IND/00002/2627`);
  });

  it('a series that never restarts carries on into the next year, with its pattern', async () => {
    const created = await api().post({ docType: 'GR', fyCode: '2627', branchId: works, pattern: 'GRN/{N}', padding: 6, restartRule: 'CONTINUE' });
    expect(created.status).toBe(201);
    for (let i = 0; i < 3; i++) await numbers.next(ctx(works), 'GR');
    const next = (await api().get(`?fyCode=2728&docType=GR&branchId=${works}`)).body.items[0];
    expect(next).toMatchObject({ id: null, restartRule: 'CONTINUE', nextNumber: 'GRN/000004' });
    expect(await numbers.next(ctx(works, '2728'), 'GR')).toBe('GRN/000004');
  });

  it('an invoice series is the GSTIN\'s: created from one branch, every branch on the GSTIN uses it; no {B}', async () => {
    const bad = await api().post({ docType: 'SINV', fyCode: '2627', branchId: works, pattern: '{B}/S/{FY}/{N}', padding: 4, restartRule: 'FY' });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toMatch(/cannot contain the branch code/);
    const res = await api().post({ docType: 'SINV', fyCode: '2627', branchId: works, pattern: 'SV/{FY}/{N}', padding: 4, restartRule: 'FY' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ scope: 'GSTIN', gstin: GSTIN, branchCodes: ['HO', 'WKS'] });
    expect(await numbers.next(ctx(co.branchId), 'SINV')).toBe('SV/2627/0001');
    expect(await numbers.next(ctx(works), 'SINV')).toBe('SV/2627/0002');
    const again = await api().post({ docType: 'SINV', fyCode: '2627', branchId: co.branchId, pattern: 'SV/{FY}/{N}', padding: 4, restartRule: 'FY' });
    expect(again.status).toBe(409);
  });

  it('a stale save gets 409 and changes nothing', async () => {
    const s = (await api().post({ docType: 'DC', fyCode: '2627', branchId: co.branchId, pattern: 'DC/{FY}/{N}', padding: 5, restartRule: 'FY' })).body;
    const first = await api().put(s.id, { pattern: 'CH/{FY}/{N}', padding: 5, restartRule: 'FY', rowVersion: s.rowVersion });
    expect(first.status).toBe(200);
    const stale = await api().put(s.id, { pattern: 'XX/{FY}/{N}', padding: 5, restartRule: 'FY', rowVersion: s.rowVersion });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('VERSION_CONFLICT');
    expect((await t.prisma.numberSeries.findUniqueOrThrow({ where: { id: s.id } })).pattern).toBe('CH/{FY}/{N:5}');
  });

  it('keeps each company\'s series to itself', async () => {
    const other = await makeTenant(t.prisma, 'Other Series Co');
    const otherAdmin = (await signIn(t, other.code, other.admin)).accessToken;
    const mine = (await api().get('?fyCode=2627&docType=PROD')).body.items.find((s: { id: string | null }) => s.id);
    expect((await api(otherAdmin).get(`/${mine.id}`)).status).toBe(404);
    expect((await api(otherAdmin).put(mine.id, { pattern: 'X/{FY}/{N}', padding: 3, restartRule: 'FY', rowVersion: mine.rowVersion })).status).toBe(404);
    const theirs = (await api(otherAdmin).get('?fyCode=2627&pageSize=100')).body.items;
    expect(theirs.every((s: { id: string | null }) => s.id === null)).toBe(true);
    // Another company's branch cannot be named.
    expect((await api(otherAdmin).post({ docType: 'QT', fyCode: '2627', branchId: co.branchId, pattern: 'Q/{FY}/{N}', padding: 3, restartRule: 'FY' })).status).toBe(400);
    expect((await t.prisma.numberSeries.findUniqueOrThrow({ where: { id: mine.id } })).pattern).toBe('{B}/PR/{FY}/{N:3}');
  });

  it('needs Number Series rights', async () => {
    const u = await makeUser(t.prisma, co.id, [await makeRole(t.prisma, co.id, ['sys.numbering.view'])], 'viewer');
    const token = (await signIn(t, co.code, u)).accessToken;
    expect((await api(token).get('')).status).toBe(200);
    expect((await api(token).post({ docType: 'VR', fyCode: '2627', branchId: co.branchId, pattern: 'V/{FY}/{N}', padding: 3, restartRule: 'FY' })).status).toBe(403);
  });
});
