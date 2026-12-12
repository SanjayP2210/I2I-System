import { randomUUID } from 'crypto';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PRODUCTION_COMPLETED, ProductionCompletedEvent } from '../src/production/prod-order.service';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 3f-1: Manufacturing Job Card (material from the order BOM, process cost, approval), requisition linked to a
 * job card and its Issue button, Issue to production (usable stock only: QC hold and rejected stock refused; FIFO cost;
 * maker-checker; stale rowVersion; cancel reversing the stock), Issue Return, Production Return of the finished item
 * (job card and production order progress, production.completed), Stock in WIP with hidden rates, My work, branch and
 * year scope and tenant isolation. Sample data only.
 */
describe('Issue, job card and WIP (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let stores: string;
  let production: string;
  let checker: string;
  let blind: string;
  let wkOnly: string;
  let other: string;
  let pump: string;
  let gear: string;
  let shaft: string;
  let main: string;
  let rej: string;
  let prodOrderId: string;
  let jc: Doc;
  let req: Doc;
  let issue: Doc;
  const completed: ProductionCompletedEvent[] = [];

  type Doc = { id: string; rowVersion: number; [k: string]: any };
  const H = (token: string, branch = 'HO', fy = '2627') => ({ ...bearer(token), 'X-Branch': branch, 'X-FY': fy });
  const api = (token: string, branch?: string, fy?: string) => ({
    get: (p: string) => t.http().get(`/api/v1${p}`).set(H(token, branch, fy)),
    post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H(token, branch, fy)).send(b),
    put: (p: string, b: object) => t.http().put(`/api/v1${p}`).set(H(token, branch, fy)).send(b),
  });
  const act = (token: string, path: string, d: Doc, action: string, body: Record<string, unknown> = {}) => api(token).post(`${path}/${d.id}/${action}`, { rowVersion: d.rowVersion, ...body });
  const usable = async (itemId: string) => {
    const rows = await t.prisma.stockLedger.findMany({ where: { tenantId: co.id, itemId, stockType: 'FRESH', OR: [{ locationId: null }, { location: { isRejected: false } }] }, select: { qtyIn: true, qtyOut: true } });
    return rows.reduce((s, r) => s + Number(r.qtyIn) - Number(r.qtyOut), 0);
  };
  const card = async () => (await api(production).get(`/production/job-cards/${jc.id}`)).body;
  const material = (c: Doc, itemId: string) => c.materials.find((m: Doc) => m.itemId === itemId);

  beforeAll(async () => {
    t = await createTestApp();
    t.app.get(EventEmitter2).on(PRODUCTION_COMPLETED, (e: ProductionCompletedEvent) => { completed.push(e); });
    co = await makeTenant(t.prisma, 'Shop Floor Co');
    await t.prisma.tenant.update({ where: { id: co.id }, data: { settings: { stockValuation: 'FIFO', allowNegativeStock: false } } });
    const wk = await t.prisma.branch.create({ data: { tenantId: co.id, code: 'WK', name: 'Sample Works' } });
    await t.prisma.userBranch.create({ data: { tenantId: co.id, userId: co.admin.id, branchId: wk.id } });
    await t.prisma.financialYear.create({ data: { tenantId: co.id, code: '2728', startDate: new Date('2027-04-01'), endDate: new Date('2028-03-31') } });
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    stores = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.stores], 'stores'))).accessToken;
    production = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.production], 'production'))).accessToken;
    const head = await makeRole(t.prisma, co.id, [
      'sto.issue.view', 'sto.issue.approve', 'sto.issue.cancel', 'sto.issue_return.view', 'sto.issue_return.approve', 'sto.issue_return.cancel',
      'prd.jobcard.view', 'prd.jobcard.approve', 'prd.jobcard.cancel', 'sto.stock.view',
    ], { name: 'Works Head' });
    checker = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [head], 'checker'))).accessToken;
    const noCost = await makeRole(t.prisma, co.id, ['sto.issue.view', 'prd.jobcard.view', 'sto.stock.view', 'sto.stock.export'], { name: 'No cost', hidden: ['purchase_rate'] });
    blind = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [noCost], 'blind'))).accessToken;
    wkOnly = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.adminRoleId], 'wkonly', [wk.id]))).accessToken;
    const oc = await makeTenant(t.prisma, 'Other Shop Co');
    other = (await signIn(t, oc.code, oc.admin)).accessToken;

    const buyer = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-SF', name: 'Sample Mixer Buyer', type: 'CUSTOMER' } })).id;
    const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
    const hsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '84743110', description: 'Sample mixers', taxId: tax18.id } });
    const item = async (code: string, name: string, purchaseRate = 0) => (await t.prisma.item.create({ data: { tenantId: co.id, code, name, uomId: co.uomId, hsnId: hsn.id, purchaseRate } })).id;
    pump = await item('SF-MIX', 'Sample Mixer Model S');
    gear = await item('SF-GEAR', 'Sample Drive Gear', 100);
    shaft = await item('SF-SHAFT', 'Sample Drive Shaft', 500);
    main = (await t.prisma.godown.create({ data: { tenantId: co.id, branchId: co.branchId, code: 'SF-MAIN', name: 'Sample Main Store' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { godownDefaultId: main } });
    const bin = (await t.prisma.locationType.findFirstOrThrow({ where: { tenantId: co.id, code: 'BIN' } })).id;
    rej = (await t.prisma.location.create({ data: { tenantId: co.id, godownId: main, locationTypeId: bin, code: 'REJ', name: 'Sample Rejected Bay', isRejected: true } })).id;
    // Stock: gear 10 at 100 then 10 at 130 (fresh), 3 on QC hold, 2 rejected; shaft 5 at 500.
    const os = (await t.prisma.voucherType.findFirstOrThrow({ where: { tenantId: co.id, code: 'OS' } })).id;
    const put = (itemId: string, date: string, qty: number, rate: number, stockType = 'FRESH', locationId: string | null = null) => t.prisma.stockLedger.create({
      data: { tenantId: co.id, branchId: co.branchId, fyCode: '2627', txnDate: new Date(date), voucherTypeId: os, docType: 'sto.opening_stock', docId: randomUUID(), itemId, godownId: main, locationId, stockType, qtyIn: qty, qtyOut: 0, rate, value: qty * rate },
    });
    await put(gear, '2026-04-01', 10, 100);
    await put(gear, '2026-05-01', 10, 130);
    await put(gear, '2026-06-01', 3, 100, 'QC_HOLD');
    await put(gear, '2026-06-02', 2, 100, 'REJECTED', rej);
    await put(shaft, '2026-04-01', 5, 500);
    // An authorised order for 2 mixers whose order BOM needs 4 gears and 1 shaft each, and its authorised production order.
    const order = await t.prisma.order.create({
      data: {
        tenantId: co.id, branchId: co.branchId, fyCode: '2627', docNo: 'SMP/HO/OP/00001/2627', docDate: new Date('2026-07-01'), partyId: buyer, status: 'A',
        lines: { create: [{ tenantId: co.id, seq: 1, itemId: pump, uomId: co.uomId, hsnId: hsn.id, gstRate: 18, qty: 2, listRate: 90000, rate: 90000, amount: 180000 }] },
        orderBom: { create: { tenantId: co.id, lines: { create: [
          { tenantId: co.id, seq: 1, productItemId: pump, itemId: gear, qty: 4, uomId: co.uomId },
          { tenantId: co.id, seq: 2, productItemId: pump, itemId: shaft, qty: 1, uomId: co.uomId },
        ] } } },
      },
    });
    prodOrderId = (await t.prisma.prodOrder.create({
      data: { tenantId: co.id, branchId: co.branchId, fyCode: '2627', docNo: 'SMP/HO/PROD/00001/2627', docDate: new Date('2026-07-05'), orderId: order.id, itemId: pump, uomId: co.uomId, qty: 2, status: 'AU' },
    })).id;
  });
  afterAll(() => t.close());

  describe('job card', () => {
    const body = (over: Record<string, unknown> = {}) => ({
      docDate: '2026-07-21', prodOrderId, qty: 2, godownId: main,
      processes: [{ process: 'Machining', startAt: '2026-07-21T09:00:00Z', endAt: '2026-07-21T11:00:00Z', costRate: 300 }], ...over,
    });

    it('Production makes a job card for an authorised production order: numbered, material from the order BOM, process cost', async () => {
      const r = await api(production).post('/production/job-cards', body());
      expect(r.status).toBe(201);
      jc = r.body;
      expect(jc).toMatchObject({ docNo: `${co.code}/HO/JC/00001/2627`, status: 'DR', itemId: pump, qty: '2', processAmount: '600' });
      expect(jc.materials.map((m: Doc) => [m.itemId, Number(m.requiredQty)])).toEqual([[gear, 8], [shaft, 2]]);
      expect(jc.processes[0]).toMatchObject({ process: 'Machining', hours: '2', amount: '600' });
    });

    it('refuses more than the production order leaves, and a stale rowVersion', async () => {
      expect((await api(production).post('/production/job-cards', body({ qty: 1 }))).body.code).toBe('JOB_CARD_ABOVE_ORDER');
      const stale = await api(production).put(`/production/job-cards/${jc.id}`, { ...body(), rowVersion: jc.rowVersion - 1 });
      expect([stale.status, stale.body.code]).toEqual([409, 'VERSION_CONFLICT']);
    });

    it('is approved by another user and then hidden cost stays hidden', async () => {
      const s = await act(production, '/production/job-cards', jc, 'submit');
      expect((await act(production, '/production/job-cards', s.body, 'approve')).status).toBe(403);
      jc = (await act(checker, '/production/job-cards', s.body, 'approve')).body;
      expect(jc.status).toBe('AU');
      const b = (await api(blind).get(`/production/job-cards/${jc.id}`)).body;
      expect(b).not.toHaveProperty('materialAmount');
      expect(b.materials[0]).not.toHaveProperty('costAmount');
      expect(b.processAmount).toBe('600');
    });
  });

  describe('requisition to issue', () => {
    it('a requisition names the job card itself; its Issue button makes a numbered draft issue linked back', async () => {
      const made = await api(production).post('/stores/requisitions', { docDate: '2026-07-22', jobCardId: jc.id, godownId: main, lines: [{ itemId: gear, qty: 8 }, { itemId: shaft, qty: 2 }] });
      expect(made.status).toBe(201);
      expect(made.body).toMatchObject({ jobCardId: jc.id, jobCardNo: jc.docNo, prodOrderId, jobCard: { id: jc.id, docNo: jc.docNo } });
      req = (await act(production, '/stores/requisitions', made.body, 'submit')).body;
      req = (await act(stores, '/stores/requisitions', req, 'issue')).body;
      expect(req.issues).toHaveLength(1);
      issue = (await api(stores).get(`/stores/issues/${req.issues[0].id}`)).body;
      expect(issue).toMatchObject({ docNo: `${co.code}/HO/ISP/00001/2627`, status: 'DR', requisitionId: req.id, jobCardId: jc.id, prodOrderId, godownId: main, voucherType: { code: 'ISP' } });
      expect(issue.lines.map((l: Doc) => [l.itemId, Number(l.requestedQty), Number(l.qty), Number(l.stockQty)])).toEqual([[gear, 8, 8, 20], [shaft, 2, 2, 5]]);
      const pending = (await api(stores).get(`/stores/issues/pending-requisitions?requisitionId=${req.id}`)).body;
      expect(pending.total).toBe(0); // the draft holds the whole request
    });

    it('never issues QC hold or rejected stock, more than was asked, or more than usable stock', async () => {
      const line = (l: Record<string, unknown>) => ({ docDate: '2026-07-22', godownId: main, jobCardId: jc.id, lines: [{ itemId: gear, qty: 1, ...l }] });
      const qc = await api(stores).post('/stores/issues', line({ stockType: 'QC_HOLD' }));
      expect([qc.status, qc.body.code]).toEqual([400, 'STOCK_TYPE_NOT_ISSUABLE']);
      expect((await api(stores).post('/stores/issues', line({ stockType: 'REJECTED' }))).body.code).toBe('STOCK_TYPE_NOT_ISSUABLE');
      expect((await api(stores).post('/stores/issues', line({ locationId: rej }))).body.code).toBe('LOCATION_REJECTED');
      expect((await api(stores).post('/stores/issues', line({ qty: 21 }))).body.code).toBe('STOCK_NOT_AVAILABLE_IN_GODOWN'); // 20 usable: 3 QC hold and 2 rejected do not count
      const gearLine = jc.materials.find((m: Doc) => m.itemId === gear).id;
      expect((await api(stores).post('/stores/issues', line({ qty: 9, jobCardLineId: gearLine }))).body.code).toBe('ISSUE_ABOVE_REQUESTED');
      expect((await api(stores).post('/stores/issues', { docDate: '2026-07-22', godownId: main, lines: [{ itemId: gear, qty: 1 }] })).body.code).toBe('PURPOSE_REQUIRED');
    });

    it('the last approval posts the stock out at FIFO cost; the requisition closes and the job card shows the material cost', async () => {
      const s = await act(stores, '/stores/issues', issue, 'submit');
      expect(s.body.status).toBe('SB');
      expect((await act(stores, '/stores/issues', s.body, 'approve')).status).toBe(403);
      issue = (await act(checker, '/stores/issues', s.body, 'approve')).body;
      expect(issue.status).toBe('AU');
      expect(await usable(gear)).toBe(12);
      expect(await usable(shaft)).toBe(3);
      const rows = await t.prisma.stockLedger.findMany({ where: { tenantId: co.id, docType: 'sto.issue', docId: issue.id }, include: { voucherType: { select: { code: true } } } });
      expect(rows.map((r) => [r.voucherType.code, r.itemId, Number(r.qtyOut), Number(r.value)]).sort()).toEqual([['ISP', gear, 8, 800], ['ISP', shaft, 2, 1000]].sort());
      const r = (await api(production).get(`/stores/requisitions/${req.id}`)).body;
      expect(r.status).toBe('CL');
      expect(r.lines.map((l: Doc) => Number(l.issuedQty))).toEqual([8, 2]);
      const c = await card();
      expect([Number(material(c, gear).issuedQty), Number(material(c, gear).costAmount)]).toEqual([8, 800]);
      expect(c).toMatchObject({ materialAmount: '1800', processAmount: '600', totalAmount: '2400', costPerUnit: 1200 });
      expect((await api(blind).get(`/stores/issues/${issue.id}`)).body.lines[0]).not.toHaveProperty('rate');
    });
  });

  describe('Stock in WIP', () => {
    it('shows what is out on the job card, with rates hidden from a role that hides them', async () => {
      const w = (await api(stores).get(`/stores/wip?jobCardId=${jc.id}`)).body;
      expect(w.items.map((r: Doc) => [r.itemCode, r.issued, r.returned, r.consumed, r.wip, r.value])).toEqual([['SF-GEAR', 8, 0, 0, 8, 800], ['SF-SHAFT', 2, 0, 0, 2, 1000]]);
      const b = (await api(blind).get('/stores/wip')).body;
      expect(b.items[0]).not.toHaveProperty('rate');
      expect(b.summary).not.toHaveProperty('wipValue');
    });
  });

  describe('issue return', () => {
    it('brings unused material back against the issue within what is out, at the issue cost', async () => {
      const line = issue.lines.find((l: Doc) => l.itemId === gear).id;
      const ir = (qty: number) => ({ kind: 'IR', docDate: '2026-07-23', issueId: issue.id, returnFrom: 'Assembly', lines: [{ purpose: 'MATERIAL', issueLineId: line, qty }] });
      expect((await api(production).post('/stores/issue-returns', ir(9))).body.code).toBe('RETURN_ABOVE_ISSUED');
      const made = await api(production).post('/stores/issue-returns', ir(2));
      expect(made.status).toBe(201);
      expect(made.body).toMatchObject({ docNo: `${co.code}/HO/IR/00001/2627`, kind: 'IR', jobCardId: jc.id });
      const s = await act(production, '/stores/issue-returns', made.body, 'submit');
      expect((await act(checker, '/stores/issue-returns', s.body, 'approve')).body.status).toBe('AU');
      expect(await usable(gear)).toBe(14);
      const c = await card();
      expect([Number(material(c, gear).issuedQty), Number(material(c, gear).returnedQty), Number(material(c, gear).costAmount)]).toEqual([8, 2, 600]);
      expect((await api(stores).get(`/stores/wip?jobCardId=${jc.id}&itemId=${gear}`)).body.items[0]).toMatchObject({ issued: 8, returned: 2, wip: 6 });
      const cancel = await act(checker, '/stores/issues', issue, 'cancel', { reason: 'Wrong job card' });
      expect([cancel.status, cancel.body.code]).toEqual([400, 'INVALID_STATUS']); // material came back against it
    });
  });

  describe('production return and completion', () => {
    it('Produce item makes a production return of the finished item within what is left; posting counts as progress', async () => {
      expect((await api(production).post('/stores/issue-returns/produce', { jobCardId: jc.id, qty: 3 })).body.code).toBe('PRODUCE_ABOVE_ORDER');
      const made = await api(production).post('/stores/issue-returns/produce', { jobCardId: jc.id, qty: 1, docDate: '2026-07-24' });
      expect(made.status).toBe(201);
      expect(made.body).toMatchObject({ docNo: `${co.code}/HO/PR/00001/2627`, kind: 'PR', lines: [expect.objectContaining({ purpose: 'FINISHED', itemId: pump, qty: '1' })] });
      const s = await act(production, '/stores/issue-returns', made.body, 'submit');
      const pr = (await act(checker, '/stores/issue-returns', s.body, 'approve')).body;
      expect(pr.status).toBe('AU');
      expect(await usable(pump)).toBe(1);
      const row = await t.prisma.stockLedger.findFirstOrThrow({ where: { tenantId: co.id, docId: pr.id }, include: { voucherType: { select: { code: true } } } });
      expect([row.voucherType.code, row.stockType, Number(row.rate)]).toEqual(['PR', 'FRESH', 1100]); // (1600 material + 600 process) / 2
      expect(await card()).toMatchObject({ completedQty: '1', status: 'AU' });
      const po = await t.prisma.prodOrder.findUniqueOrThrow({ where: { id: prodOrderId }, include: { order: { select: { status: true } }, progress: true } });
      expect([Number(po.completedQty), po.status, po.order.status, po.progress.length]).toEqual([1, 'AU', 'PE', 1]);
      expect((await api(stores).get(`/stores/wip?jobCardId=${jc.id}&itemId=${gear}`)).body.items[0]).toMatchObject({ consumed: 4, wip: 2 });
      expect((await act(checker, '/stores/issue-returns', pr, 'cancel', { reason: 'Counted twice' })).body.code).toBe('INVALID_STATUS');
    });

    it('the last unit completes the job card and the production order, which raises production.completed', async () => {
      const made = (await api(production).post('/stores/issue-returns/produce', { jobCardId: jc.id, qty: 1, docDate: '2026-07-25' })).body;
      const s = await act(production, '/stores/issue-returns', made, 'submit');
      expect((await act(checker, '/stores/issue-returns', s.body, 'approve')).body.status).toBe('AU');
      expect(await card()).toMatchObject({ completedQty: '2', status: 'CL' });
      expect((await t.prisma.prodOrder.findUniqueOrThrow({ where: { id: prodOrderId } })).status).toBe('CL');
      expect(completed.map((e) => e.prodOrderId)).toEqual([prodOrderId]);
      expect((await act(checker, '/production/job-cards', await card(), 'cancel', { reason: 'Not needed' })).body.code).toBe('INVALID_STATUS');
    });
  });

  describe('cancel, maker-checker and My work', () => {
    let spare: Doc;
    it('the maker cannot approve; a stale rowVersion is refused; the checker sees it in My work', async () => {
      const po2 = (await t.prisma.prodOrder.create({
        data: { tenantId: co.id, branchId: co.branchId, fyCode: '2627', docNo: 'SMP/HO/PROD/00002/2627', docDate: new Date('2026-07-26'), orderId: (await t.prisma.prodOrder.findUniqueOrThrow({ where: { id: prodOrderId } })).orderId, itemId: pump, uomId: co.uomId, qty: 1, status: 'AU' },
      })).id;
      const made = await api(admin).post('/stores/issues', { docDate: '2026-07-26', godownId: main, prodOrderId: po2, issueTo: 'Line 2', lines: [{ itemId: shaft, qty: 1 }] });
      expect(made.status).toBe(201);
      spare = (await act(admin, '/stores/issues', made.body, 'submit')).body;
      const own = await act(admin, '/stores/issues', spare, 'approve');
      expect([own.status, own.body.code]).toEqual([403, 'MAKER_CHECKER']);
      const mine = (await api(checker).get('/my-work')).body.groups.find((g: Doc) => g.type === 'sto.issue');
      expect(mine.items.map((i: Doc) => i.number)).toEqual([spare.docNo]);
      const stale = await api(checker).post(`/stores/issues/${spare.id}/approve`, { rowVersion: spare.rowVersion - 1 });
      expect([stale.status, stale.body.code]).toEqual([409, 'VERSION_CONFLICT']);
      spare = (await act(checker, '/stores/issues', spare, 'approve')).body;
      expect(spare.status).toBe('AU');
      expect(await usable(shaft)).toBe(2);
    });

    it('cancel needs a reason and reverses the stock', async () => {
      expect((await act(checker, '/stores/issues', spare, 'cancel')).body.code).toBe('REASON_REQUIRED');
      const c = await act(checker, '/stores/issues', spare, 'cancel', { reason: 'Issued to the wrong line' });
      expect(c.body.status).toBe('CN');
      expect(await usable(shaft)).toBe(3);
      expect(await t.prisma.stockLedger.count({ where: { tenantId: co.id, docId: spare.id, reversesId: { not: null } } })).toBe(1);
    });
  });

  describe('scope and isolation', () => {
    it('another company sees none of it', async () => {
      expect((await api(other).get(`/stores/issues/${issue.id}`)).status).toBe(404);
      expect((await api(other).get(`/production/job-cards/${jc.id}`)).status).toBe(404);
      expect((await api(other).get('/stores/wip')).body.items).toEqual([]);
      expect((await api(other).post('/stores/issue-returns/produce', { jobCardId: jc.id, qty: 1 })).status).toBe(404);
    });

    it('another branch or year sees none of it', async () => {
      expect((await api(wkOnly, 'WK').get(`/stores/issues/${issue.id}`)).status).toBe(404);
      expect((await api(wkOnly, 'WK').get('/stores/wip')).body.items).toEqual([]);
      expect((await api(admin, 'HO', '2728').get(`/production/job-cards/${jc.id}`)).status).toBe(404);
      expect((await api(admin, 'HO', '2728').get('/stores/issues')).body.total).toBe(0);
    });
  });
});
