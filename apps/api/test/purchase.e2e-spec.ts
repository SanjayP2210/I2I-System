import * as ExcelJS from 'exceljs';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { INDENT_APPROVED, SHORTAGE_CALCULATED } from '@erp/shared';
import type { IndentApprovedEvent } from '../src/purchase/indent.service';
import type { ShortageCalculatedEvent } from '../src/purchase/shortage.service';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant, TestUser } from './helpers';

/**
 * Phase 3b: the Material Shortage List (required - usable stock - open POs - open indents; minimum stock levels),
 * Raise indent, indents (numbering per branch, Approval Rules with maker-checker, reasons, revisions, indent.approved
 * after the commit), the no-duplicate rule, the manual indent rule (customised parts only, a reason, new part codes),
 * the automatic indent on order confirmation (shortage.calculated), requisitions (Issue makes a draft issue, Indent
 * asks Purchase), hidden rates, stale rowVersion, branch and year scope and tenant isolation. Sample data only.
 */
describe('Shortage, indents and requisitions (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let events: EventEmitter2;
  let admin: string;
  let approver: string;
  let purchase: string;
  let production: string;
  let productionUser: TestUser;
  let stores: string;
  let design: string;
  let control: string;
  let controlUser: TestUser;
  let blind: string;
  let party: string;
  let pump: string; // the product, with a master BOM: shaft x1, bolt x8 with 5 % scrap
  let shaft: string;
  let bolt: string;
  let oil: string; // kept by minimum stock level
  let special: string; // a customised part Design adds to one order's BOM
  let gasket: string; // asked for by a requisition
  let mainG: string;
  let wkG: string; // a godown of the other branch
  let o1: Doc; // pump x2, due first
  const calculated: ShortageCalculatedEvent[] = [];
  const approvedEvents: { event: IndentApprovedEvent; statusAtEvent: string | undefined }[] = [];

  type Doc = { id: string; rowVersion: number; [k: string]: any };
  const H = (token: string, branch = 'HO', fy = '2627') => ({ ...bearer(token), 'X-Branch': branch, 'X-FY': fy });
  const api = (token: string, branch?: string, fy?: string) => ({
    get: (p: string) => t.http().get(`/api/v1${p}`).set(H(token, branch, fy)),
    post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H(token, branch, fy)).send(b),
    put: (p: string, b: object) => t.http().put(`/api/v1${p}`).set(H(token, branch, fy)).send(b),
  });
  const orderBody = (over: Record<string, unknown> = {}) => ({
    docDate: '2026-07-01', deliveryDate: '2026-08-01', partyId: party, poNo: 'PO-PUR-1', poDate: '2026-06-28', orderType: 'PR_STD', lines: [{ itemId: pump, qty: 2 }], ...over,
  });
  const authorised = async (over: Record<string, unknown> = {}): Promise<Doc> => {
    const o = await api(admin).post('/orders', orderBody(over));
    expect(o.status).toBe(201);
    const a = await api(approver).post(`/orders/${o.body.id}/approve`, { rowVersion: o.body.rowVersion });
    expect(a.body.status).toBe('A');
    return a.body;
  };
  const shortage = async (query: string, token = purchase) => {
    const res = await api(token).get(`/purchase/shortage${query}`);
    expect(res.status).toBe(200);
    return res.body as { items: Doc[]; total: number; summary: Record<string, number> };
  };
  const row = (rows: Doc[], itemId: string, orderId?: string) => rows.find((r) => r.itemId === itemId && (orderId === undefined || r.orderId === orderId))!;
  const raise = (lines: object[], token = purchase) => api(token).post('/purchase/shortage/indents', { lines });
  const indent = async (id: string, token = admin) => (await api(token).get(`/purchase/indents/${id}`)).body as Doc;
  const act = (token: string, d: Doc, action: string, body: Record<string, unknown> = {}) => api(token).post(`/purchase/indents/${d.id}/${action}`, { rowVersion: d.rowVersion, ...body });
  const xlsxHeader = async (path: string, token: string) => {
    const res = await api(token).get(path).buffer(true).parse((r, cb) => { const c: Buffer[] = []; r.on('data', (x: Buffer) => c.push(x)); r.on('end', () => cb(null, Buffer.concat(c))); });
    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    return (wb.worksheets[0].getRow(1).values as string[]).filter(Boolean);
  };

  beforeAll(async () => {
    t = await createTestApp();
    events = t.app.get(EventEmitter2);
    events.on(SHORTAGE_CALCULATED, (e: ShortageCalculatedEvent) => { calculated.push(e); });
    events.on(INDENT_APPROVED, async (e: IndentApprovedEvent) => {
      approvedEvents.push({ event: e, statusAtEvent: (await t.prisma.indent.findUnique({ where: { id: e.indentId } }))?.status });
    });
    co = await makeTenant(t.prisma, 'Purchase Co');
    const gujarat = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '24' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId: gujarat } });
    const wk = await t.prisma.branch.create({ data: { tenantId: co.id, code: 'WK', name: 'Sample Works', stateId: gujarat } });
    await t.prisma.userBranch.create({ data: { tenantId: co.id, userId: co.admin.id, branchId: wk.id } });
    await t.prisma.financialYear.create({ data: { tenantId: co.id, code: '2728', startDate: new Date('2027-04-01'), endDate: new Date('2028-03-31') } });
    admin = (await signIn(t, co.code, co.admin)).accessToken;

    party = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-PUR', name: 'Sample Pump Buyer', type: 'CUSTOMER', stateId: gujarat } })).id;
    const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
    const hsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '84137091', description: 'Sample pumps and parts', taxId: tax18.id } });
    await t.prisma.hsnRate.create({ data: { tenantId: co.id, hsnId: hsn.id, taxId: tax18.id, effectiveFrom: new Date('2025-01-01') } });
    const item = async (code: string, name: string, purchaseRate: number, salesRate = 0) =>
      (await t.prisma.item.create({ data: { tenantId: co.id, code, name, uomId: co.uomId, hsnId: hsn.id, purchaseRate, salesRate } })).id;
    pump = await item('PU-PUMP', 'Sample Pump Model B', 0, 50000);
    shaft = await item('PU-SHAFT', 'Sample Shaft', 1200);
    bolt = await item('PU-BOLT', 'Sample Bolt M10', 10);
    oil = await item('PU-OIL', 'Sample Hydraulic Oil', 50);
    special = await item('PU-SPCL', 'Sample Special Coupling', 500);
    gasket = await item('PU-GSKT', 'Sample Gasket', 20);

    const head = await makeRole(t.prisma, co.id, [
      'ord.order.view', 'ord.order.approve', 'prd.bom.view', 'prd.bom.approve', 'pur.indent.view', 'pur.indent.approve', 'sto.opening_stock.view', 'sto.opening_stock.approve',
    ], { name: 'Works Head' });
    approver = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [head], 'approver'))).accessToken;
    purchase = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.purchase], 'purchase'))).accessToken;
    productionUser = await makeUser(t.prisma, co.id, [co.roles.production], 'production');
    production = (await signIn(t, co.code, productionUser)).accessToken;
    stores = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.stores], 'stores'))).accessToken;
    design = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.design], 'design'))).accessToken;
    controlUser = await makeUser(t.prisma, co.id, [co.roles.order_control], 'control');
    control = (await signIn(t, co.code, controlUser)).accessToken;
    const noCost = await makeRole(t.prisma, co.id, ['pur.shortage.view', 'pur.shortage.export', 'pur.indent.view'], { name: 'No cost', hidden: ['purchase_rate'] });
    blind = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [noCost], 'blind'))).accessToken;

    // The pump's master BOM, authorised before the orders, so each order copies it.
    const b = await api(design).post('/production/boms', { itemId: pump, lines: [{ itemId: shaft, qty: 1 }, { itemId: bolt, qty: 8, scrapPct: 5 }] });
    expect(b.status).toBe(201);
    const bs = (await api(design).post(`/production/boms/${b.body.id}/submit`, { rowVersion: b.body.rowVersion })).body;
    expect((await api(approver).post(`/production/boms/${bs.id}/approve`, { rowVersion: bs.rowVersion })).body.status).toBe('AU');

    mainG = (await api(admin).post('/masters/godowns', { branchId: co.branchId, code: 'PU-MAIN', name: 'Sample Main Store' })).body.id;
    wkG = (await t.prisma.godown.create({ data: { tenantId: co.id, branchId: wk.id, code: 'WK-MAIN', name: 'Sample Works Store' } })).id;
    // Opening stock: shaft 1, bolt 4, oil 3, gasket 2.
    const os = await api(stores).post('/stores/opening-stock', {
      docDate: '2026-04-01',
      lines: [{ itemId: shaft, godownId: mainG, qty: 1, rate: 1000 }, { itemId: bolt, godownId: mainG, qty: 4, rate: 8 }, { itemId: oil, godownId: mainG, qty: 3, rate: 45 }, { itemId: gasket, godownId: mainG, qty: 2, rate: 15 }],
    });
    expect(os.status).toBe(201);
    const osb = (await api(stores).post(`/stores/opening-stock/${os.body.id}/submit`, { rowVersion: os.body.rowVersion })).body;
    expect((await api(approver).post(`/stores/opening-stock/${osb.id}/approve`, { rowVersion: osb.rowVersion })).body.status).toBe('AU');

    o1 = await authorised();
  });
  afterAll(() => t.close());

  describe('Material Shortage List', () => {
    it('shortage = required - usable stock - open POs - open indents, per order BOM line, and raises shortage.calculated', async () => {
      const before = calculated.length;
      const list = await shortage(`?orderId=${o1.id}`);
      expect(list.total).toBe(2);
      // Shaft: 1 per pump x 2 = 2; 1 in stock. Bolt: 8 x 2 + 5 % scrap = 16.8; 4 in stock. No purchase orders before 3c.
      expect(row(list.items, shaft)).toMatchObject({ source: 'SHORTAGE', orderNo: o1.docNo, required: 2, stock: 1, onOrder: 0, onIndent: 0, shortage: 1, status: 'SHORT', rate: 1200, value: 1200 });
      expect(row(list.items, bolt)).toMatchObject({ required: 16.8, stock: 4, onOrder: 0, onIndent: 0, shortage: 12.8, status: 'SHORT', value: 128 });
      expect(list.summary).toEqual({ shortLines: 2, shortQty: 13.8, shortValue: 1328 });
      expect(calculated.length).toBe(before + 1);
      expect(calculated[calculated.length - 1]).toMatchObject({ tenantId: co.id, trigger: 'LIST', orderId: o1.id });
      expect(calculated[calculated.length - 1].short).toHaveLength(2);
    });

    it('filters by order, item, status and order date', async () => {
      expect((await shortage(`?itemId=${bolt}`)).items.map((r) => r.itemId)).toEqual([bolt]);
      expect((await shortage(`?orderId=${o1.id}&status=IN_STOCK`)).total).toBe(0);
      expect((await shortage('?from=2026-07-02')).total).toBe(0);
      expect((await shortage('?from=2026-07-01&to=2026-07-01')).total).toBe(2);
      expect((await api(purchase).get('/purchase/shortage?status=LOW')).status).toBe(400);
    });

    it('hides rates and values, also in the export, from a role that hides the purchase rate', async () => {
      const list = await shortage(`?orderId=${o1.id}`, blind);
      expect(list.items[0]).not.toHaveProperty('rate');
      expect(list.items[0]).not.toHaveProperty('value');
      expect(list.summary).not.toHaveProperty('shortValue');
      const hidden = await xlsxHeader(`/purchase/shortage/export?orderId=${o1.id}`, blind);
      expect(hidden).toEqual(expect.arrayContaining(['Order', 'Production order', 'Item code', 'Required', 'Stock', 'On order', 'On indent', 'Shortage', 'Status']));
      expect(hidden).not.toContain('Purchase rate');
      expect(hidden).not.toContain('Shortage value');
      expect(await xlsxHeader(`/purchase/shortage/export?orderId=${o1.id}`, purchase)).toEqual(expect.arrayContaining(['Purchase rate', 'Shortage value']));
      expect((await api(production).get('/purchase/shortage/export')).status).toBe(403); // Production views the list; Purchase exports it
    });
  });

  describe('indents from the shortage list', () => {
    let first: Doc;

    it('Raise indent turns the picked lines into a draft indent numbered from the IND series of the branch', async () => {
      const list = await shortage(`?orderId=${o1.id}`);
      const res = await raise([{ key: row(list.items, shaft).key }, { key: row(list.items, bolt).key, qty: 10 }]);
      expect(res.status).toBe(201);
      expect(res.body.indents).toHaveLength(1);
      expect(res.body.indents[0].docNo).toBe(`${co.code}/HO/IND/00001/2627`);
      first = await indent(res.body.indents[0].id);
      expect(first).toMatchObject({ status: 'DR', department: 'PURCHASE', orderId: o1.id, totalQty: '11', totalValue: '1300', revision: 0 });
      expect(first.lines.map((l: Doc) => [l.itemId, l.qty, l.source, l.stockQty])).toEqual([[shaft, '1', 'SHORTAGE', '1'], [bolt, '10', 'SHORTAGE', '4']]);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entity: 'pur.indent', entityId: first.id, action: 'CREATE' } })).toBe(1);

      const after = await shortage(`?orderId=${o1.id}`);
      expect(row(after.items, shaft)).toMatchObject({ onIndent: 1, shortage: 0, status: 'INDENTED' });
      expect(row(after.items, bolt)).toMatchObject({ onIndent: 10, shortage: 2.8, status: 'SHORT' });
    });

    it('no duplicate: a quantity already on an open indent cannot be indented again, raised or edited', async () => {
      const list = await shortage(`?orderId=${o1.id}`);
      expect((await raise([{ key: row(list.items, shaft).key }])).body.code).toBe('ALREADY_INDENTED');
      expect((await raise([{ key: row(list.items, bolt).key, qty: 3 }])).body.code).toBe('ALREADY_INDENTED'); // only 2.8 is short
      const body = (lines: object[]) => ({ docDate: '2026-07-05', department: 'PURCHASE', orderId: o1.id, lines, rowVersion: first.rowVersion });
      const twice = await api(purchase).put(`/purchase/indents/${first.id}`, body([{ itemId: shaft, qty: 2, source: 'SHORTAGE' }, { itemId: bolt, qty: 10, source: 'SHORTAGE' }]));
      expect(twice.status).toBe(400);
      expect(twice.body.code).toBe('ALREADY_INDENTED');
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entity: 'pur.indent', action: 'DUPLICATE_REFUSED' } })).toBeGreaterThanOrEqual(1);
      // The indent itself is left out, so it may take the whole shortage of its lines.
      const ok = await api(purchase).put(`/purchase/indents/${first.id}`, body([{ itemId: shaft, qty: 1, source: 'SHORTAGE' }, { itemId: bolt, qty: 12.8, source: 'SHORTAGE' }]));
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ totalQty: '13.8', totalValue: '1328', docNo: first.docNo });
      const stale = await api(purchase).put(`/purchase/indents/${first.id}`, body([{ itemId: shaft, qty: 1, source: 'SHORTAGE' }]));
      expect(stale.status).toBe(409);
      first = ok.body;
    });

    it('maker-checker through the Approval Rules; indent.approved goes out after the commit', async () => {
      const sb = (await act(admin, first, 'submit')).body;
      expect(sb).toMatchObject({ status: 'SB' });
      const own = await act(admin, sb, 'approve');
      expect(own.status).toBe(403);
      expect(own.body.code).toBe('MAKER_CHECKER');
      expect((await act(admin, sb, 'reject', { reason: 'Own' })).body.code).toBe('MAKER_CHECKER');
      expect((await act(production, sb, 'approve')).status).toBe(403); // no approve right
      expect((await act(approver, sb, 'reject')).body.code).toBe('REASON_REQUIRED');
      const before = approvedEvents.length;
      const au = await act(approver, sb, 'approve');
      expect(au.status).toBe(200);
      expect(au.body).toMatchObject({ status: 'AU', authByName: 'Sample approver', enteredByName: `Sample admin` });
      expect(approvedEvents.length).toBe(before + 1);
      expect(approvedEvents[approvedEvents.length - 1]).toMatchObject({ statusAtEvent: 'AU', event: { indentId: first.id, docNo: first.docNo, orderId: o1.id } });
      expect(approvedEvents[approvedEvents.length - 1].event.lines).toHaveLength(2);
      first = au.body;
    });

    it('an authorised indent is revised (number kept); a rejected one gives its quantity back to the list', async () => {
      const rev = await act(admin, first, 'revise');
      expect(rev.status).toBe(200);
      expect(rev.body).toMatchObject({ status: 'DR', revision: 1, docNo: first.docNo, authBy: null });
      expect(rev.body.revisions).toEqual([expect.objectContaining({ revision: 0, totalQty: '13.8' })]);
      const sb = (await act(purchase, rev.body, 'submit')).body;
      const rj = await act(approver, sb, 'reject', { reason: 'Buy the shaft from the other vendor' });
      expect(rj.body).toMatchObject({ status: 'RJ', reason: 'Buy the shaft from the other vendor' });
      const back = await shortage(`?orderId=${o1.id}`);
      expect(row(back.items, shaft)).toMatchObject({ onIndent: 0, shortage: 1, status: 'SHORT' });
      expect(row(back.items, bolt)).toMatchObject({ onIndent: 0, shortage: 12.8 });

      // The shaft is indented again; the rejected indent can then not be sent again with it.
      const again = await raise([{ key: row(back.items, shaft).key }]);
      expect(again.body.indents[0].docNo).toBe(`${co.code}/HO/IND/00002/2627`); // refused saves took no number
      expect((await act(purchase, rj.body, 'submit')).body.code).toBe('ALREADY_INDENTED');
      expect((await act(admin, rj.body, 'cancel')).body.code).toBe('REASON_REQUIRED');
      expect((await act(purchase, rj.body, 'cancel', { reason: 'Replaced' })).status).toBe(403); // cancel is a control right
      const cn = await act(admin, rj.body, 'cancel', { reason: 'Replaced by a new indent' });
      expect(cn.body).toMatchObject({ status: 'CN', reason: 'Replaced by a new indent' });
      expect((await act(admin, cn.body, 'cancel', { reason: 'Again' })).body.code).toBe('INVALID_STATUS');
    });
  });

  describe('minimum stock levels', () => {
    it('Purchase and Stores keep the levels: approved items, a godown of the branch, max not below min, one per item and godown', async () => {
      const lv = { itemId: oil, godownId: mainG, minQty: 10, maxQty: 25, batchQty: 5 };
      expect((await api(production).post('/purchase/stock-levels', lv)).status).toBe(403);
      expect((await api(purchase).post('/purchase/stock-levels', { ...lv, maxQty: 5 })).body.code).toBe('INVALID_LEVEL');
      expect((await api(purchase).post('/purchase/stock-levels', { ...lv, godownId: wkG })).body.code).toBe('GODOWN_NOT_IN_BRANCH');
      const made = await api(purchase).post('/purchase/stock-levels', lv);
      expect(made.status).toBe(201);
      expect((await api(stores).post('/purchase/stock-levels', lv)).body.code).toBe('LEVEL_EXISTS');
      const listed = (await api(production).get('/purchase/stock-levels')).body.items;
      expect(listed).toEqual([expect.objectContaining({ itemId: oil, minQty: '10', maxQty: '25', batchQty: '5', stockQty: 3 })]);
      expect((await api(purchase).put(`/purchase/stock-levels/${made.body.id}`, { ...lv, rowVersion: made.body.rowVersion + 1 })).status).toBe(409);
      expect((await api(purchase).put(`/purchase/stock-levels/${made.body.id}`, { ...lv, rowVersion: made.body.rowVersion })).status).toBe(200);
    });

    it('an item below its minimum joins the list up to the maximum in whole batches, and is indented once', async () => {
      const list = await shortage('?source=MIN_STOCK');
      expect(list.items).toEqual([expect.objectContaining({ key: `MIN:${oil}`, orderId: null, orderNo: null, required: 25, stock: 3, onIndent: 0, shortage: 25, minQty: 10, maxQty: 25, status: 'SHORT' })]);
      const res = await raise([{ key: `MIN:${oil}` }]);
      expect(res.status).toBe(201);
      const d = await indent(res.body.indents[0].id);
      expect(d).toMatchObject({ orderId: null, status: 'DR' });
      expect(d.lines).toEqual([expect.objectContaining({ itemId: oil, qty: '25', source: 'MIN_STOCK', minQty: '10', maxQty: '25', stockQty: '3' })]);
      expect((await shortage('?source=MIN_STOCK')).total).toBe(0); // 3 in stock + 25 on indent is above the minimum
      expect((await raise([{ key: `MIN:${oil}` }])).body.code).toBe('SHORTAGE_LINE_NOT_FOUND');
    });
  });

  describe('manual indents', () => {
    const manual = (over: Record<string, unknown> = {}) => ({ docDate: '2026-07-10', department: 'PRODUCTION', orderId: o1.id, manualReason: 'Coupling made to the customer drawing', lines: [{ itemId: special, qty: 2 }], ...over });

    beforeAll(async () => {
      // Design adds a customised part to this order's BOM only (origin ADDED): 1 per pump, so 2 are needed.
      const ob = await t.prisma.orderBom.findUniqueOrThrow({ where: { orderId: o1.id } });
      await t.prisma.orderBomLine.create({ data: { tenantId: co.id, orderBomId: ob.id, seq: 50, productItemId: pump, itemId: special, qty: 1, uomId: co.uomId, origin: 'ADDED' } });
    });

    it('Production indents customised parts of an order only, with a reason', async () => {
      expect((await api(production).post('/purchase/indents', manual({ manualReason: '' }))).body.code).toBe('MANUAL_REASON_REQUIRED');
      expect((await api(production).post('/purchase/indents', manual({ orderId: null }))).body.code).toBe('MANUAL_NEEDS_ORDER');
      expect((await api(production).post('/purchase/indents', manual({ lines: [{ itemId: shaft, qty: 1 }] }))).body.code).toBe('NOT_CUSTOMISED_PART');
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entity: 'pur.indent', action: 'MANUAL_REFUSED' } })).toBe(3);
      expect((await api(production).post('/purchase/indents', manual({ lines: [{ itemId: special, qty: 3 }] }))).body.code).toBe('ALREADY_INDENTED'); // 2 are short
      const ok = await api(production).post('/purchase/indents', manual());
      expect(ok.status).toBe(201);
      expect(ok.body).toMatchObject({ status: 'DR', department: 'PRODUCTION', manualReason: 'Coupling made to the customer drawing', createdByName: 'Sample production' });
      expect(ok.body.lines).toEqual([expect.objectContaining({ itemId: special, qty: '2', source: 'MANUAL', newPart: false })]);
      expect((await api(production).post('/purchase/indents', manual({ lines: [{ itemId: special, qty: 1 }] }))).body.code).toBe('ALREADY_INDENTED');
      expect(row((await shortage(`?orderId=${o1.id}`)).items, special)).toMatchObject({ required: 2, onIndent: 2, shortage: 0, status: 'INDENTED' });
    });

    it('a new part code is made from the indent when none exists (needs the Item Master create right)', async () => {
      const newPart = { name: 'Sample Special Flange', uomId: co.uomId, itemGroup: '05', itemType: 'CP' };
      expect((await api(production).post('/purchase/indents', manual({ lines: [{ newPart, qty: 1 }] }))).status).toBe(403);
      const res = await api(admin).post('/purchase/indents', manual({ lines: [{ newPart, qty: 1 }] }));
      expect(res.status).toBe(201);
      expect(res.body.lines[0]).toMatchObject({ newPart: true, source: 'MANUAL', qty: '1' });
      expect(res.body.lines[0].item.code).toMatch(/^05CP\d{6}$/);
      expect(await t.prisma.item.count({ where: { tenantId: co.id, name: 'Sample Special Flange' } })).toBe(1);
      expect((await api(admin).post('/purchase/indents', manual({ lines: [{ itemId: special, newPart, qty: 1, source: 'SHORTAGE' }] }))).body.code).toBe('NEW_PART_MANUAL_ONLY');
    });

    it('a role that hides the purchase rate sees no rate or value on an indent', async () => {
      const id = (await api(admin).get('/purchase/indents?status=DR')).body.items[0].id;
      const d = await indent(id, blind);
      expect(d).not.toHaveProperty('totalValue');
      expect(d.lines[0]).not.toHaveProperty('rate');
      expect((await api(blind).get('/purchase/indents')).body.items[0]).not.toHaveProperty('totalValue');
    });
  });

  describe('requisitions', () => {
    let req: Doc;

    it('Production asks Stores for approved items against an order, production order or job card', async () => {
      const body = { docDate: '2026-07-12', orderId: o1.id, lines: [{ itemId: gasket, qty: 5 }] };
      expect((await api(production).post('/stores/requisitions', { ...body, orderId: null })).body.code).toBe('PURPOSE_REQUIRED');
      const pending = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'PU-NEW', name: 'Sample unapproved part', uomId: co.uomId, approvalStatus: 'SUBMITTED' } })).id;
      expect((await api(production).post('/stores/requisitions', { ...body, lines: [{ itemId: pending, qty: 1 }] })).body.code).toBe('MASTER_NOT_APPROVED');
      const made = await api(production).post('/stores/requisitions', body);
      expect(made.status).toBe(201);
      expect(made.body).toMatchObject({ docNo: `${co.code}/HO/REQ/00001/2627`, status: 'DR', orderId: o1.id });
      req = (await api(production).post(`/stores/requisitions/${made.body.id}/submit`, { rowVersion: made.body.rowVersion })).body;
      expect(req.status).toBe('OP');
      expect((await api(production).put(`/stores/requisitions/${req.id}`, { ...body, rowVersion: req.rowVersion })).body.code).toBe('INVALID_STATUS');
    });

    it('Issue makes one draft issue for Stores; Indent asks Purchase for what stock does not cover, once', async () => {
      const go = (token: string, action: string, extra: object = {}) => api(token).post(`/stores/requisitions/${req.id}/${action}`, { rowVersion: req.rowVersion, ...extra });
      expect((await go(production, 'issue')).status).toBe(403); // issuing is Stores' right
      const issued = await go(stores, 'issue');
      expect(issued.status).toBe(200);
      req = issued.body;
      const draft = await t.prisma.issue.findFirstOrThrow({ where: { tenantId: co.id, requisitionId: req.id }, include: { lines: true } });
      // 3f-1: the draft is numbered from the ISP series and takes the branch's main godown when the requisition names none.
      expect(draft).toMatchObject({ status: 'DR', docNo: `${co.code}/HO/ISP/00001/2627`, requisitionId: req.id, godownId: mainG });
      expect(draft.lines.map((l) => [l.itemId, Number(l.requestedQty), Number(l.qty)])).toEqual([[gasket, 5, 2]]); // 2 in stock
      expect((await go(stores, 'issue')).body.code).toBe('DRAFT_ISSUE_EXISTS');
      expect((await go(stores, 'indent')).status).toBe(403); // indenting is Production's or Purchase's right
      const ind = await go(production, 'indent');
      expect(ind.status).toBe(200);
      req = ind.body;
      expect(req.indents).toHaveLength(1);
      const d = await indent(req.indents[0].id);
      expect(d).toMatchObject({ department: 'PRODUCTION', requisitionId: req.id, orderId: o1.id, status: 'DR' });
      expect(d.lines).toEqual([expect.objectContaining({ itemId: gasket, qty: '3', source: 'SHORTAGE', requisitionLineId: req.lines[0].id })]);
      expect((await go(production, 'indent')).body.code).toBe('NOTHING_TO_INDENT');
      expect((await go(production, 'cancel', { reason: 'Not needed' })).status).toBe(403); // cancel is a control right
      expect((await go(admin, 'cancel')).body.code).toBe('REASON_REQUIRED');
      expect((await api(production).post(`/stores/requisitions/${req.id}/close`, { rowVersion: req.rowVersion - 1 })).status).toBe(409);
      expect((await go(production, 'close')).body.status).toBe('CL');
    });
  });

  describe('automatic indent on order confirmation', () => {
    it('confirming an order works out its shortage (shortage.calculated) and raises a draft indent for it', async () => {
      // Due later than the first order, so the stock left goes to the first order.
      const o2 = await authorised({ deliveryDate: '2026-12-01', lines: [{ itemId: pump, qty: 1 }], poNo: 'PO-PUR-2' });
      const short = await shortage(`?orderId=${o2.id}`);
      expect(row(short.items, shaft)).toMatchObject({ required: 1, stock: 0, shortage: 1 });
      expect(row(short.items, bolt)).toMatchObject({ required: 8.4, stock: 0, shortage: 8.4 });
      const c = await api(control).post(`/orders/${o2.id}/clear`, { rowVersion: o2.rowVersion, paymentTermsConfirmed: true, advanceReceived: 0, confirmedAmount: Number(o2.grandTotal) });
      expect(c.status).toBe(200);
      expect(calculated.some((e) => e.trigger === 'ORDER_CONFIRMED' && e.orderId === o2.id && e.short.length === 2)).toBe(true);
      const auto = await t.prisma.indent.findMany({ where: { tenantId: co.id, orderId: o2.id }, include: { lines: true } });
      expect(auto).toHaveLength(1);
      expect(auto[0]).toMatchObject({ status: 'DR', createdBy: controlUser.id, department: 'PURCHASE' });
      expect(auto[0].lines.map((l) => [l.itemId, Number(l.qty), l.source]).sort()).toEqual([[bolt, 8.4, 'SHORTAGE'], [shaft, 1, 'SHORTAGE']].sort());
      const after = await shortage(`?orderId=${o2.id}`);
      expect(after.items.every((r) => r.shortage === 0 && r.status === 'INDENTED')).toBe(true);

      // A production order for it shows on its lines.
      const planned = await api(control).post(`/orders/${o2.id}/plan`, { rowVersion: c.body.rowVersion });
      expect(planned.status).toBe(200);
      const p = await api(production).post('/production/orders', { orderId: o2.id, itemId: pump, qty: 1, docDate: '2026-07-20' });
      expect(p.status).toBe(201);
      expect((await shortage(`?orderId=${o2.id}`)).items.every((r) => r.prodOrderNo === p.body.docNo)).toBe(true);
    });
  });

  describe('scope and isolation', () => {
    it('indents and requisitions belong to their branch and year', async () => {
      const id = (await api(admin).get('/purchase/indents')).body.items[0].id;
      expect((await api(admin).get(`/purchase/indents/${id}`)).status).toBe(200);
      expect((await api(admin, 'WK').get(`/purchase/indents/${id}`)).status).toBe(404);
      expect((await api(admin, 'WK').get('/purchase/indents')).body.total).toBe(0);
      expect((await api(admin, 'WK').get('/purchase/shortage')).body.total).toBe(0);
      expect((await api(admin, 'HO', '2728').get(`/purchase/indents/${id}`)).status).toBe(404);
      expect((await api(admin, 'HO', '2728').get('/stores/requisitions')).body.total).toBe(0);
      const outside = await api(production).post('/purchase/indents', { docDate: '2027-05-01', department: 'PRODUCTION', orderId: o1.id, manualReason: 'x', lines: [{ itemId: special, qty: 1 }] });
      expect(outside.body.code).toBe('DATE_OUTSIDE_YEAR');
      expect((await api(stores).get('/purchase/indents')).status).toBe(403); // Stores has no indent rights
    });

    it('another company sees none of it and cannot use its orders, lines or levels', async () => {
      const other = await makeTenant(t.prisma, 'Other Purchase Co');
      const them = (await signIn(t, other.code, other.admin)).accessToken;
      const ours = (await api(admin).get('/purchase/indents')).body.items[0];
      const req = (await api(admin).get('/stores/requisitions')).body.items[0];
      const level = (await api(admin).get('/purchase/stock-levels')).body.items[0];
      expect((await api(them).get(`/purchase/indents/${ours.id}`)).status).toBe(404);
      expect((await api(them).get('/purchase/indents')).body.total).toBe(0);
      expect((await api(them).get('/purchase/shortage')).body.total).toBe(0);
      expect((await api(them).post('/purchase/shortage/indents', { lines: [{ key: `MIN:${oil}` }] })).body.code).toBe('SHORTAGE_LINE_NOT_FOUND');
      expect((await api(them).get(`/stores/requisitions/${req.id}`)).status).toBe(404);
      expect((await api(them).put(`/purchase/stock-levels/${level.id}`, { itemId: oil, godownId: mainG, minQty: 1, rowVersion: level.rowVersion })).status).toBe(404);
      expect((await api(them).post('/purchase/indents', { docDate: '2026-07-10', department: 'PURCHASE', orderId: o1.id, manualReason: 'x', lines: [{ itemId: special, qty: 1 }] })).status).toBe(404);
      expect((await api(them).post(`/purchase/indents/${ours.id}/submit`, { rowVersion: ours.rowVersion })).status).toBe(404);
    });
  });
});
