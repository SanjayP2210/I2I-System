import { randomUUID } from 'crypto';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 3f-2: stock reports (Valuation, Ageing, Non-moving, Min/Max; Item Consumption runs in the Phase 3 close-out
 * chain) and Daily Inspection: figures from the stock ledger, filters, totals, hidden rates (also in the export),
 * permissions, branch and year scope, tenant isolation, maker-checker, rowVersion. Sample data only.
 */
describe('Stock reports and daily inspection (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let checker: string;
  let stores: string;
  let quality: string;
  let blind: string;
  let sales: string;
  let wkOnly: string;
  let other: string;
  let bolt: string;
  let nut: string;
  let main: string;
  let side: string;
  let wkGodown: string;

  type Doc = { id: string; rowVersion: number; [k: string]: any };
  const H = (token: string, branch = 'HO', fy = '2627') => ({ ...bearer(token), 'X-Branch': branch, 'X-FY': fy });
  const api = (token: string, branch?: string, fy?: string) => ({
    get: (p: string) => t.http().get(`/api/v1${p}`).set(H(token, branch, fy)),
    post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H(token, branch, fy)).send(b),
    put: (p: string, b: object) => t.http().put(`/api/v1${p}`).set(H(token, branch, fy)).send(b),
  });

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Reports Co');
    await t.prisma.tenant.update({ where: { id: co.id }, data: { settings: { stockValuation: 'FIFO', allowNegativeStock: false } } });
    const wk = await t.prisma.branch.create({ data: { tenantId: co.id, code: 'WK', name: 'Sample Works' } });
    await t.prisma.userBranch.create({ data: { tenantId: co.id, userId: co.admin.id, branchId: wk.id } });
    await t.prisma.financialYear.create({ data: { tenantId: co.id, code: '2728', startDate: new Date('2027-04-01'), endDate: new Date('2028-03-31') } });
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    checker = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.adminRoleId], 'checker'))).accessToken;
    stores = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.stores], 'stores'))).accessToken;
    quality = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.quality], 'quality'))).accessToken;
    sales = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.sales], 'sales'))).accessToken;
    const noCost = await makeRole(t.prisma, co.id, ['sto.stock_report.view', 'sto.stock_report.export'], { name: 'Reports no cost', hidden: ['purchase_rate'] });
    blind = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [noCost], 'blind'))).accessToken;
    wkOnly = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.adminRoleId], 'wkonly', [wk.id]))).accessToken;
    const oc = await makeTenant(t.prisma, 'Other Reports Co');
    other = (await signIn(t, oc.code, oc.admin)).accessToken;

    const item = async (code: string, name: string, itemGroup: string) => (await t.prisma.item.create({ data: { tenantId: co.id, code, name, uomId: co.uomId, itemGroup } })).id;
    bolt = await item('RP-BOLT', 'Sample Hex Bolt M10', 'FASTENER');
    nut = await item('RP-NUT', 'Sample Hex Nut M10', 'FASTENER');
    main = (await t.prisma.godown.create({ data: { tenantId: co.id, branchId: co.branchId, code: 'RP-MAIN', name: 'Sample Main Store' } })).id;
    side = (await t.prisma.godown.create({ data: { tenantId: co.id, branchId: co.branchId, code: 'RP-SIDE', name: 'Sample Side Store' } })).id;
    wkGodown = (await t.prisma.godown.create({ data: { tenantId: co.id, branchId: wk.id, code: 'RP-WK', name: 'Sample Works Store' } })).id;
    const os = (await t.prisma.voucherType.findFirstOrThrow({ where: { tenantId: co.id, code: 'OS' } })).id;
    const put = (itemId: string, godownId: string, date: string, qtyIn: number, qtyOut: number, rate: number, branchId = co.branchId) => t.prisma.stockLedger.create({
      data: { tenantId: co.id, branchId, fyCode: '2627', txnDate: new Date(date), voucherTypeId: os, docType: 'sto.opening_stock', docId: randomUUID(), itemId, godownId, stockType: 'FRESH', qtyIn, qtyOut, rate, value: (qtyIn + qtyOut) * rate },
    });
    // Bolt: 10 at 10 (Jan), 10 at 12 (Jun) in main, 4 out (Jun 20); 5 at 11 in side (Jun). Nut: 6 at 5 in main, untouched since January.
    await put(bolt, main, '2026-01-05', 10, 0, 10);
    await put(bolt, main, '2026-06-01', 10, 0, 12);
    await put(bolt, main, '2026-06-20', 0, 4, 10);
    await put(bolt, side, '2026-06-10', 5, 0, 11);
    await put(nut, main, '2026-01-05', 6, 0, 5);
    await put(bolt, wkGodown, '2026-06-01', 100, 0, 9, wk.id);
    // Levels: bolt 30 to 50 (below), nut 1 to 4 (above).
    await t.prisma.itemStockLevel.createMany({ data: [
      { tenantId: co.id, itemId: bolt, godownId: main, minQty: 30, maxQty: 50, batchQty: 10 },
      { tenantId: co.id, itemId: nut, godownId: main, minQty: 1, maxQty: 4 },
    ] });
  });
  afterAll(() => t.close());

  describe('stock reports', () => {
    it('valuation: per item at the company method (FIFO) as on the date, with totals', async () => {
      const r = await api(stores).get('/stores/stock/valuation?asOf=2026-06-30');
      expect(r.status).toBe(200);
      // Bolt: 21 left: FIFO layers 6 at 10, 10 at 12, 5 at 11 = 235 (rate 11.1905). Nut: 6 at 5.
      expect(r.body.items.map((x: Doc) => [x.itemCode, x.qty, x.value])).toEqual([['RP-BOLT', 21, 235], ['RP-NUT', 6, 30]]);
      expect(r.body.summary).toMatchObject({ method: 'FIFO', totalQty: 27, totalValue: 265 });
      // As on an earlier date, and one godown.
      expect((await api(stores).get('/stores/stock/valuation?asOf=2026-05-31')).body.summary.totalQty).toBe(16);
      expect((await api(stores).get(`/stores/stock/valuation?asOf=2026-06-30&godownId=${side}`)).body.items.map((x: Doc) => [x.itemCode, x.qty])).toEqual([['RP-BOLT', 5]]);
      expect((await api(stores).get(`/stores/stock/valuation?asOf=2026-06-30&itemId=${nut}`)).body.total).toBe(1);
      expect((await api(stores).get('/stores/stock/valuation?itemGroup=fastener')).body.total).toBe(2);
    });

    it('ageing: stock aged from its receipts, oldest out first, in buckets', async () => {
      const r = await api(stores).get('/stores/stock/ageing?asOf=2026-06-30&buckets=30,90');
      const b = r.body.items.find((x: Doc) => x.itemCode === 'RP-BOLT');
      // 6 left from January (176 days), 10 from 1 June and 5 from 10 June (under 31 days).
      expect(b.buckets).toEqual({ D0_30: { qty: 15, value: 175 }, D31_90: { qty: 0, value: 0 }, D91_PLUS: { qty: 6, value: 60 } });
      expect(b.oldestDays).toBe(176);
      expect(r.body.summary.buckets.map((x: Doc) => [x.key, x.qty])).toEqual([['D0_30', 15], ['D31_90', 0], ['D91_PLUS', 12]]);
      expect((await api(stores).get('/stores/stock/ageing?buckets=90,30')).body.code).toBe('INVALID_BUCKETS');
    });

    it('non-moving: items with stock and no movement for N days', async () => {
      const r = await api(stores).get('/stores/stock/non-moving?asOf=2026-06-30&days=90');
      expect(r.body.items.map((x: Doc) => [x.itemCode, x.qty, x.lastMove, x.daysIdle])).toEqual([['RP-NUT', 6, '2026-01-05', 176]]);
      expect(r.body.summary).toMatchObject({ days: 90, items: 1, totalValue: 30 });
      expect((await api(stores).get('/stores/stock/non-moving?asOf=2026-06-30&days=5')).body.total).toBe(2);
    });

    it('min/max: below minimum with the suggested order in batches, above maximum, and the indent key', async () => {
      const r = await api(stores).get('/stores/stock/min-max?asOf=2026-06-30');
      expect(r.body.items.map((x: Doc) => [x.itemCode, x.status, x.stock, x.suggestedQty, x.excessQty])).toEqual([['RP-BOLT', 'BELOW_MIN', 21, 30, 0], ['RP-NUT', 'ABOVE_MAX', 6, 0, 2]]);
      expect(r.body.items[0].indentKey).toBe(`MIN:${bolt}`);
      expect(r.body.summary).toMatchObject({ belowMin: 1, aboveMax: 1 });
      expect((await api(stores).get('/stores/stock/min-max?status=ABOVE_MAX')).body.total).toBe(1);
      // One godown: its own level and stock.
      expect((await api(stores).get(`/stores/stock/min-max?godownId=${main}&itemId=${bolt}`)).body.items[0]).toMatchObject({ godownCode: 'RP-MAIN', stock: 16 });
    });

    it('a role that hides the purchase rate sees quantities only, also in the export', async () => {
      for (const path of ['valuation', 'ageing', 'non-moving?days=5', 'min-max']) {
        const r = await api(blind).get(`/stores/stock/${path}`);
        expect(r.status).toBe(200);
        expect(JSON.stringify(r.body)).not.toMatch(/"(rate|value|totalValue|stockValue)"/);
      }
      expect((await api(blind).get('/stores/stock/valuation/export')).status).toBe(200);
      const audit = await t.prisma.auditLog.findFirst({ where: { tenantId: co.id, entity: 'stock-valuation', action: 'EXPORT' }, orderBy: { createdAt: 'desc' } });
      expect((audit!.after as { columns: string[] }).columns).not.toContain('value');
    });

    it('needs the report key: Sales is refused; Quality may view but not export', async () => {
      expect((await api(sales).get('/stores/stock/valuation')).status).toBe(403);
      expect((await api(quality).get('/stores/stock/valuation')).status).toBe(200);
      expect((await api(quality).get('/stores/stock/valuation/export')).status).toBe(403);
    });

    it('branch scope: another branch sees its own stock; a godown of another branch is refused', async () => {
      const wkView = (await api(wkOnly, 'WK').get('/stores/stock/valuation')).body;
      expect(wkView.items.map((x: Doc) => [x.itemCode, x.qty])).toEqual([['RP-BOLT', 100]]);
      expect((await api(wkOnly).get('/stores/stock/valuation')).status).toBe(403);
      expect((await api(stores).get(`/stores/stock/valuation?godownId=${wkGodown}`)).body.code).toBe('GODOWN_NOT_IN_BRANCH');
    });

    it('tenant isolation: another company sees none of this stock', async () => {
      for (const path of ['valuation', 'ageing', 'non-moving', 'min-max', 'consumption']) {
        const r = await api(other).get(`/stores/stock/${path}`);
        expect([r.status, r.body.total]).toEqual([200, 0]);
      }
      expect((await api(other).get(`/stores/stock/valuation?godownId=${main}`)).body.code).toBe('GODOWN_NOT_IN_BRANCH');
    });
  });

  describe('daily inspection', () => {
    let di: Doc;
    const body = (over: Record<string, unknown> = {}) => ({
      docDate: '2026-07-10', shift: 'FIRST', subject: 'ITEM', itemId: bolt, qty: 50, remarks: 'Sample first-off check',
      lines: [{ parameter: 'Thread pitch', specification: '1.5 mm', value: '1.5', result: 'PASS' }, { parameter: 'Head height', specification: '6.4 +/- 0.2', value: '6.9', result: 'FAIL' }], ...over,
    });

    it('Quality enters a day\'s inspection: numbered per branch, failed when a parameter fails', async () => {
      const r = await api(quality).post('/quality/daily-inspections', body());
      expect(r.status).toBe(201);
      di = r.body;
      expect(di).toMatchObject({ docNo: `${co.code}/HO/DI/00001/2627`, status: 'DR', result: 'FAIL', failedCount: 1, shift: 'FIRST' });
      expect(di.lines.map((l: Doc) => [l.parameter, l.result])).toEqual([['Thread pitch', 'PASS'], ['Head height', 'FAIL']]);
    });

    it('refuses a failure without its value, a missing subject, a date outside the year, a stale rowVersion', async () => {
      expect((await api(quality).post('/quality/daily-inspections', body({ lines: [{ parameter: 'Length', result: 'FAIL' }] }))).body.code).toBe('PARAMETER_INVALID');
      expect((await api(quality).post('/quality/daily-inspections', body({ subject: 'MACHINE', itemId: null }))).body.code).toBe('SUBJECT_REQUIRED');
      expect((await api(quality).post('/quality/daily-inspections', body({ docDate: '2027-05-01' }))).body.code).toBe('DATE_OUTSIDE_YEAR');
      const stale = await api(quality).put(`/quality/daily-inspections/${di.id}`, { ...body(), rowVersion: di.rowVersion - 1 });
      expect([stale.status, stale.body.code]).toEqual([409, 'VERSION_CONFLICT']);
    });

    it('is approved by another user than the inspector (maker-checker), with an audit trail', async () => {
      const s = (await api(quality).post(`/quality/daily-inspections/${di.id}/submit`, { rowVersion: di.rowVersion })).body;
      expect(s.status).toBe('SB');
      // The admin entered nothing, but name the admin as inspector on a second one: then the admin cannot approve it.
      const own = (await api(admin).post('/quality/daily-inspections', body({ subject: 'PROCESS', process: 'Thread rolling', itemId: null }))).body;
      const ownSb = (await api(admin).post(`/quality/daily-inspections/${own.id}/submit`, { rowVersion: own.rowVersion })).body;
      const self = await api(admin).post(`/quality/daily-inspections/${own.id}/approve`, { rowVersion: ownSb.rowVersion });
      expect([self.status, self.body.code]).toEqual([403, 'MAKER_CHECKER']);
      expect((await api(quality).post(`/quality/daily-inspections/${di.id}/approve`, { rowVersion: s.rowVersion })).status).toBe(403);
      di = (await api(checker).post(`/quality/daily-inspections/${di.id}/approve`, { rowVersion: s.rowVersion })).body;
      expect(di.status).toBe('AU');
      const log = await t.prisma.auditLog.findMany({ where: { tenantId: co.id, entity: 'qc.inspection', entityId: di.id }, select: { action: true } });
      expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(['CREATE', 'SUBMIT', 'APPROVE']));
    });

    it('lists with filters and exports', async () => {
      expect((await api(quality).get('/quality/daily-inspections?result=FAIL&status=AU')).body.items.map((x: Doc) => x.id)).toEqual([di.id]);
      expect((await api(quality).get(`/quality/daily-inspections?itemId=${bolt}&from=2026-07-01&to=2026-07-31`)).body.total).toBe(1);
      expect((await api(quality).get('/quality/daily-inspections?q=thread rolling')).body.total).toBe(1);
      expect((await api(quality).get('/quality/daily-inspections/export')).status).toBe(200);
      expect((await api(sales).get('/quality/daily-inspections')).status).toBe(403);
    });

    it('branch and year scope, and tenant isolation', async () => {
      expect((await api(admin, 'WK').get('/quality/daily-inspections')).body.total).toBe(0);
      expect((await api(admin, 'WK').get(`/quality/daily-inspections/${di.id}`)).status).toBe(404);
      expect((await api(admin, 'HO', '2728').get('/quality/daily-inspections')).body.total).toBe(0);
      expect((await api(other).get(`/quality/daily-inspections/${di.id}`)).status).toBe(404);
      expect((await api(other).get('/quality/daily-inspections')).body.total).toBe(0);
    });
  });
});
