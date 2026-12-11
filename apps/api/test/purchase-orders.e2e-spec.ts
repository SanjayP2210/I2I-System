import * as ExcelJS from 'exceljs';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PO_APPROVED } from '@erp/shared';
import type { PoApprovedEvent } from '../src/purchase/purchase-order.service';
import { ShortageService } from '../src/purchase/shortage.service';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 3c: the vendor price master (maker-checker approval, no overlap, hidden rates), Pending indents to draft POs
 * grouped by vendor (partial quantities, one indent over several POs), purchase orders (numbering per branch, totals
 * and GST from the HSN rate on the PO date, Approval Rules with amount bands and maker-checker, reject and cancel with
 * a reason, po.approved after the commit), the indent quantities kept in step (cancel gives them back to the indent and
 * the shortage list), the real open PO quantity in the shortage list, the Purchase Lines View, My work, hidden rates,
 * stale rowVersion, branch and year scope and tenant isolation. Sample data only.
 */
describe('Purchase orders and vendor prices (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let shortageSvc: ShortageService;
  let admin: string;
  let head: string; // Purchase Head: step 1, approval limit 10,000
  let final: string; // Final approver: step 2, no limit
  let purchase: string;
  let blind: string; // hides purchase_rate
  let other: string; // another company's admin
  let wkOnly: string; // works in WK only
  let v1: string; // Gujarat supplier (same state: CGST and SGST)
  let v2: string; // Maharashtra supplier (IGST)
  let buyer: string; // customer only
  let oil: string;
  let seal: string;
  let indent: Doc;
  let oilLine: string;
  let sealLine: string;
  let po1: Doc; // V1, oil 8 of 20
  let po2: Doc; // V2, seal 50
  let po3: Doc; // V2, oil 12 (the rest)
  let big: Doc; // seal 1000: above the head's limit
  const approvedEvents: { event: PoApprovedEvent; statusAtEvent: string | undefined }[] = [];

  type Doc = { id: string; rowVersion: number; [k: string]: any };
  const H = (token: string, branch = 'HO', fy = '2627') => ({ ...bearer(token), 'X-Branch': branch, 'X-FY': fy });
  const api = (token: string, branch?: string, fy?: string) => ({
    get: (p: string) => t.http().get(`/api/v1${p}`).set(H(token, branch, fy)),
    post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H(token, branch, fy)).send(b),
    put: (p: string, b: object) => t.http().put(`/api/v1${p}`).set(H(token, branch, fy)).send(b),
  });
  const po = async (id: string, token = admin) => (await api(token).get(`/purchase/orders/${id}`)).body as Doc;
  const act = (token: string, d: Doc, action: string, body: Record<string, unknown> = {}) => api(token).post(`/purchase/orders/${d.id}/${action}`, { rowVersion: d.rowVersion, ...body });
  const line = (id: string) => t.prisma.indentLine.findUniqueOrThrow({ where: { id } });
  const openPos = async (itemId: string) => shortageSvc.openPurchaseOrders(t.prisma, co.id, co.branchId, [itemId]);
  const openIndents = async (itemId: string) => shortageSvc.openIndents(t.prisma, co.id, co.branchId, [itemId]);
  const bodyOf = (d: Doc, over: Record<string, unknown> = {}) => ({
    docDate: d.docDate.slice(0, 10), vendorId: d.vendorId, rowVersion: d.rowVersion,
    lines: d.lines.map((l: Doc) => ({ itemId: l.itemId, indentLineId: l.indentLineId, qty: Number(l.qty), rate: Number(l.rate), discPct: Number(l.discPct), ...(l.deliveryDays !== null ? { deliveryDays: l.deliveryDays } : {}) })),
    ...over,
  });
  const xlsxHeader = async (path: string, token: string) => {
    const res = await api(token).get(path).buffer(true).parse((r, cb) => { const c: Buffer[] = []; r.on('data', (x: Buffer) => c.push(x)); r.on('end', () => cb(null, Buffer.concat(c))); });
    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    return (wb.worksheets[0].getRow(1).values as string[]).filter(Boolean);
  };
  const submitAndApprove = async (d: Doc, approver = head) => {
    const s = await act(purchase, d, 'submit');
    expect(s.status).toBe(200);
    const a = await act(approver, s.body, 'approve');
    expect(a.status).toBe(200);
    return a.body as Doc;
  };

  beforeAll(async () => {
    t = await createTestApp();
    shortageSvc = t.app.get(ShortageService);
    t.app.get(EventEmitter2).on(PO_APPROVED, async (e: PoApprovedEvent) => {
      approvedEvents.push({ event: e, statusAtEvent: (await t.prisma.purchaseOrder.findUnique({ where: { id: e.poId } }))?.status });
    });
    co = await makeTenant(t.prisma, 'PO Co');
    const gujarat = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '24' } })).id;
    const maharashtra = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '27' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId: gujarat } });
    const wk = await t.prisma.branch.create({ data: { tenantId: co.id, code: 'WK', name: 'Sample Works', stateId: gujarat } });
    await t.prisma.userBranch.create({ data: { tenantId: co.id, userId: co.admin.id, branchId: wk.id } });
    await t.prisma.financialYear.create({ data: { tenantId: co.id, code: '2728', startDate: new Date('2027-04-01'), endDate: new Date('2028-03-31') } });
    admin = (await signIn(t, co.code, co.admin)).accessToken;

    v1 = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'V-CAST', name: 'Sample Castings Supplier', type: 'VENDOR', stateId: gujarat, gstin: '24AAACS1111A1Z1' } })).id;
    v2 = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'V-SEAL', name: 'Sample Seals Trading', type: 'BOTH', stateId: maharashtra, gstin: '27AAACS2222B1Z2' } })).id;
    buyer = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-ONLY', name: 'Sample Buyer Only', type: 'CUSTOMER', stateId: gujarat } })).id;
    const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
    const hsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '40169320', description: 'Sample seals and oils', taxId: tax18.id } });
    await t.prisma.hsnRate.create({ data: { tenantId: co.id, hsnId: hsn.id, taxId: tax18.id, effectiveFrom: new Date('2025-01-01') } });
    oil = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'PO-OIL', name: 'Sample Hydraulic Oil', uomId: co.uomId, hsnId: hsn.id, purchaseRate: 50 } })).id;
    seal = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'PO-SEAL', name: 'Sample Oil Seal', uomId: co.uomId, hsnId: hsn.id, purchaseRate: 20 } })).id;

    const headRole = await makeRole(t.prisma, co.id, [
      'pur.indent.view', 'pur.indent.approve', 'pur.po.view', 'pur.po.approve', 'mst.vendor_price.view', 'mst.vendor_price.approve',
    ], { name: 'Purchase Head', limits: { 'pur.po.approve': 10000 } });
    const finalRole = await makeRole(t.prisma, co.id, ['pur.po.view', 'pur.po.approve'], { name: 'Final approver' });
    head = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [headRole], 'head'))).accessToken;
    final = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [finalRole], 'final'))).accessToken;
    purchase = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.purchase], 'purchase'))).accessToken;
    const noCost = await makeRole(t.prisma, co.id, ['pur.po.view', 'pur.po.export', 'mst.vendor_price.view', 'mst.vendor_price.create'], { name: 'No cost', hidden: ['purchase_rate'] });
    blind = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [noCost], 'blind'))).accessToken;
    wkOnly = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.adminRoleId], 'wkonly', [wk.id]))).accessToken;
    // Amount bands (Approval Rules): every PO goes to the Purchase Head first; above 10,000 a second step goes to the Final approver.
    await t.prisma.approvalRule.createMany({ data: [
      { tenantId: co.id, docType: 'pur.po', step: 1, minAmount: 0, maxAmount: null, roleId: headRole },
      { tenantId: co.id, docType: 'pur.po', step: 2, minAmount: 10000, maxAmount: null, roleId: finalRole },
    ] });
    const oc = await makeTenant(t.prisma, 'Other PO Co');
    other = (await signIn(t, oc.code, oc.admin)).accessToken;

    // Minimum stock levels with no stock: oil 10 to 20, seal 30 to 50. Raise one indent for both, approved.
    const g = (await t.prisma.godown.create({ data: { tenantId: co.id, branchId: co.branchId, code: 'PO-MAIN', name: 'Sample Main Store' } })).id;
    expect((await api(purchase).post('/purchase/stock-levels', { itemId: oil, godownId: g, minQty: 10, maxQty: 20 })).status).toBe(201);
    expect((await api(purchase).post('/purchase/stock-levels', { itemId: seal, godownId: g, minQty: 30, maxQty: 50 })).status).toBe(201);
    const raised = await api(purchase).post('/purchase/shortage/indents', { lines: [{ key: `MIN:${oil}` }, { key: `MIN:${seal}` }] });
    expect(raised.status).toBe(201);
    const ind = (await api(admin).get(`/purchase/indents/${raised.body.indents[0].id}`)).body;
    const sub = await api(purchase).post(`/purchase/indents/${ind.id}/submit`, { rowVersion: ind.rowVersion });
    indent = (await api(head).post(`/purchase/indents/${ind.id}/approve`, { rowVersion: sub.body.rowVersion })).body;
    expect(indent.status).toBe('AU');
    oilLine = indent.lines.find((l: Doc) => l.itemId === oil).id;
    sealLine = indent.lines.find((l: Doc) => l.itemId === seal).id;
  });
  afterAll(() => t.close());

  describe('vendor price master', () => {
    let oilPrice: Doc;

    it('a new price waits for another user\'s approval; only approved prices are suggested', async () => {
      const r = await api(purchase).post('/masters/vendor-prices', { vendorId: v1, itemId: oil, rate: 45, validFrom: '2026-04-01', vendorPartCode: 'CS-OIL-46' });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ approvalStatus: 'SUBMITTED', rate: '45', uom: { id: co.uomId } });
      oilPrice = r.body;
      const pending = (await api(purchase).get('/purchase/orders/pending-indents?on=2026-07-25')).body;
      expect(pending.items.find((l: Doc) => l.itemId === oil)).toMatchObject({ pending: 20, suggestedVendorId: null });
      // The maker cannot approve their own price; a user without the key cannot either.
      expect((await api(purchase).post(`/masters/vendor-prices/${oilPrice.id}/approve`, { rowVersion: oilPrice.rowVersion })).status).toBe(403);
      const own = (await api(admin).post('/masters/vendor-prices', { vendorId: v2, itemId: seal, rate: 18, validFrom: '2026-04-01' })).body;
      const selfApprove = await api(admin).post(`/masters/vendor-prices/${own.id}/approve`, { rowVersion: own.rowVersion });
      expect(selfApprove.status).toBe(403);
      expect(selfApprove.body.code).toBe('MAKER_CHECKER');
      // My work shows the head both prices to approve.
      const work = (await api(head).get('/my-work')).body;
      expect(work.groups.find((g: Doc) => g.type === 'mst.vendor_price').items).toHaveLength(2);
      expect((await api(head).post(`/masters/vendor-prices/${own.id}/approve`, { rowVersion: own.rowVersion })).body.approvalStatus).toBe('APPROVED');
      oilPrice = (await api(head).post(`/masters/vendor-prices/${oilPrice.id}/approve`, { rowVersion: oilPrice.rowVersion })).body;
      expect(oilPrice.approvalStatus).toBe('APPROVED');
      const best = await api(purchase).get(`/masters/vendor-prices/best?itemId=${oil}&on=2026-07-25&qty=8`);
      expect(best.body.price).toMatchObject({ vendorId: v1, rate: 45 });
    });

    it('refuses overlapping prices, a customer as vendor and a reject without a reason', async () => {
      const overlap = await api(purchase).post('/masters/vendor-prices', { vendorId: v1, itemId: oil, rate: 44, validFrom: '2026-06-01' });
      expect(overlap.status).toBe(400);
      expect(overlap.body.code).toBe('PRICE_OVERLAP');
      const bulk = await api(purchase).post('/masters/vendor-prices', { vendorId: v1, itemId: oil, rate: 40, minQty: 500, validFrom: '2026-06-01', draft: true });
      expect(bulk.status).toBe(201);
      expect(bulk.body.approvalStatus).toBe('DRAFT');
      const cust = await api(purchase).post('/masters/vendor-prices', { vendorId: buyer, itemId: oil, rate: 44, validFrom: '2026-06-01' });
      expect(cust.body.code).toBe('PARTY_NOT_VENDOR');
      const sub = (await api(purchase).post(`/masters/vendor-prices/${bulk.body.id}/submit`, { rowVersion: bulk.body.rowVersion })).body;
      expect((await api(head).post(`/masters/vendor-prices/${sub.id}/reject`, { rowVersion: sub.rowVersion })).body.code).toBe('REASON_REQUIRED');
      expect((await api(head).post(`/masters/vendor-prices/${sub.id}/reject`, { rowVersion: sub.rowVersion, reason: 'Sample: bulk rate not agreed' })).body.approvalStatus).toBe('REJECTED');
      // A stale rowVersion changes nothing.
      expect((await api(purchase).put(`/masters/vendor-prices/${oilPrice.id}`, { vendorId: v1, itemId: oil, rate: 45, validFrom: '2026-04-01', rowVersion: oilPrice.rowVersion - 1 })).status).toBe(409);
    });

    it('a role hiding the purchase rate sees no rate and cannot set one', async () => {
      const r = await api(blind).get(`/masters/vendor-prices/${oilPrice.id}`);
      expect(r.status).toBe(200);
      expect(r.body.rate).toBeUndefined();
      expect((await api(blind).get('/masters/vendor-prices')).body.items.every((x: Doc) => x.rate === undefined)).toBe(true);
      expect((await api(blind).post('/masters/vendor-prices', { vendorId: v1, itemId: seal, rate: 1, validFrom: '2026-04-01' })).status).toBe(403);
    });
  });

  describe('pending indents to purchase orders', () => {
    it('lists approved indent lines with the vendor the price master suggests', async () => {
      const res = await api(purchase).get('/purchase/orders/pending-indents?on=2026-07-25');
      expect(res.status).toBe(200);
      expect(res.body.items.find((l: Doc) => l.indentLineId === oilLine)).toMatchObject({ indentNo: indent.docNo, pending: 20, source: 'MIN_STOCK', suggestedVendorId: v1, suggestedRate: 45 });
      expect(res.body.items.find((l: Doc) => l.indentLineId === sealLine)).toMatchObject({ pending: 50, suggestedVendorId: v2, suggestedRate: 18 });
      expect((await api(blind).get('/purchase/orders/pending-indents')).status).toBe(403);
    });

    it('makes one draft PO per vendor, numbered per branch, with part of a line; tax from the HSN rate on the PO date', async () => {
      const res = await api(purchase).post('/purchase/orders/from-indents', { docDate: '2026-07-25', lines: [{ indentLineId: oilLine, qty: 8 }, { indentLineId: sealLine }] });
      expect(res.status).toBe(201);
      expect(res.body.orders.map((o: Doc) => [o.vendorId, o.docNo])).toEqual([[v1, `${co.code}/HO/G/POI/2627/0001`], [v2, `${co.code}/HO/G/POI/2627/0002`]]);
      po1 = await po(res.body.orders[0].id);
      po2 = await po(res.body.orders[1].id);
      // V1 is in the branch's state: CGST and SGST at 9 % each on 8 x 45.
      expect(po1).toMatchObject({ status: 'DR', intraState: true, taxType: 'GST', vendorGstin: '24AAACS1111A1Z1', subTotal: '360', cgstTotal: '32.4', sgstTotal: '32.4', igstTotal: '0', grandTotal: '424.8', baseTotal: '424.8' });
      expect(po1.lines[0]).toMatchObject({ itemId: oil, indentLineId: oilLine, qty: '8', rate: '45', gstRate: '18', amount: '360' });
      expect(po1.taxSummary).toEqual([{ title: 'CGST', ratePct: 9, amount: 32.4 }, { title: 'SGST', ratePct: 9, amount: 32.4 }]);
      // V2 is in another state: IGST.
      expect(po2).toMatchObject({ intraState: false, subTotal: '900', igstTotal: '162', grandTotal: '1062' });
      // The indent keeps what is on POs; a draft PO is not ordered yet, so the shortage list still counts it on indent.
      expect(await line(oilLine)).toMatchObject({ poQty: expect.anything() });
      expect(Number((await line(oilLine)).poQty)).toBe(8);
      expect(Number((await line(oilLine)).poAuthQty)).toBe(0);
      expect(await openPos(oil)).toEqual([]);
      expect(await openIndents(oil)).toEqual([{ itemId: oil, orderId: null, qty: 20 }]);
      expect((await api(admin).get(`/purchase/indents/${indent.id}`)).body.lines.find((l: Doc) => l.id === oilLine).poQty).toBe('8');
    });

    it('takes the rest of the line on another PO with a chosen vendor; never more than is left', async () => {
      const base = { docDate: '2026-07-26', vendorId: v2, refNo: 'BY MAIL', qcType: 'SUPPLIER' };
      const over = await api(purchase).post('/purchase/orders', { ...base, lines: [{ itemId: oil, indentLineId: oilLine, qty: 13, rate: 47 }] });
      expect(over.status).toBe(400);
      expect(over.body.code).toBe('QTY_ABOVE_INDENT');
      expect(over.body.message).toMatch(/Only 12/);
      const wrong = await api(purchase).post('/purchase/orders', { ...base, lines: [{ itemId: seal, indentLineId: oilLine, qty: 1 }] });
      expect(wrong.body.code).toBe('ITEM_NOT_ON_INDENT');
      const ok = await api(purchase).post('/purchase/orders', { ...base, lines: [{ itemId: oil, indentLineId: oilLine, qty: 12, rate: 47, deliveryDays: 10 }] });
      expect(ok.status).toBe(201);
      po3 = ok.body;
      expect(po3).toMatchObject({ docNo: `${co.code}/HO/G/POI/2627/0003`, qcType: 'SUPPLIER', refNo: 'BY MAIL', igstTotal: '101.52', grandTotal: '665.52' });
      expect(po3.lines[0].dueDate.slice(0, 10)).toBe('2026-08-05');
      expect(Number((await line(oilLine)).poQty)).toBe(20);
      // Nothing is left of the oil line: it leaves Pending indents, and another PO is refused.
      expect((await api(purchase).get('/purchase/orders/pending-indents')).body.items.some((l: Doc) => l.indentLineId === oilLine)).toBe(false);
      const again = await api(purchase).post('/purchase/orders/from-indents', { docDate: '2026-07-26', lines: [{ indentLineId: oilLine }] });
      expect(again.body.code).toBe('QTY_ABOVE_INDENT');
      // While part of it is on a PO, the indent cannot be cancelled.
      const cur = (await api(admin).get(`/purchase/indents/${indent.id}`)).body;
      expect((await api(admin).post(`/purchase/indents/${indent.id}/cancel`, { rowVersion: cur.rowVersion, reason: 'Sample' })).body.code).toBe('ON_PURCHASE_ORDER');
    });

    it('refuses a customer as vendor, an unapproved vendor and a date outside the year', async () => {
      const l = [{ itemId: seal, qty: 1 }];
      expect((await api(purchase).post('/purchase/orders', { docDate: '2026-07-26', vendorId: buyer, lines: l })).body.code).toBe('PARTY_NOT_VENDOR');
      expect((await api(purchase).post('/purchase/orders', { docDate: '2027-05-01', vendorId: v1, lines: l })).body.code).toBe('DATE_OUTSIDE_YEAR');
      await t.prisma.party.update({ where: { id: v1 }, data: { approvalStatus: 'SUBMITTED' } });
      expect((await api(purchase).post('/purchase/orders', { docDate: '2026-07-26', vendorId: v1, lines: l })).body.code).toBe('MASTER_NOT_APPROVED');
      await t.prisma.party.update({ where: { id: v1 }, data: { approvalStatus: 'APPROVED' } });
    });

    it('edits a draft with rowVersion; a stale rowVersion changes nothing', async () => {
      const put = await api(purchase).put(`/purchase/orders/${po1.id}`, bodyOf(po1, { refNo: 'VERBAL', lines: [{ itemId: oil, indentLineId: oilLine, qty: 8, deliveryDays: 10 }] }));
      expect(put.status).toBe(200);
      expect(put.body).toMatchObject({ refNo: 'VERBAL', rowVersion: po1.rowVersion + 1, grandTotal: '424.8' }); // rate left out: the vendor price again
      expect(put.body.lines[0].dueDate.slice(0, 10)).toBe('2026-08-04');
      const stale = await api(purchase).put(`/purchase/orders/${po1.id}`, bodyOf(po1, { refNo: 'STALE' }));
      expect(stale.status).toBe(409);
      expect(stale.body.code).toBe('VERSION_CONFLICT');
      expect((await act(purchase, po1, 'submit')).status).toBe(409);
      po1 = put.body;
    });
  });

  describe('approval with amount bands and maker-checker', () => {
    it('step 1 approves within the head\'s limit; po.approved goes out after the commit; the shortage list counts it on order', async () => {
      const s = (await act(purchase, po1, 'submit')).body;
      expect(s).toMatchObject({ status: 'SB', approvalStep: 1, waitingFor: 'Purchase Head' });
      expect((await act(purchase, s, 'approve')).status).toBe(403); // no approve key
      expect((await act(admin, s, 'approve')).body.code).toBe('NOT_STEP_APPROVER');
      const pending = (await api(head).get('/purchase/orders?status=SB')).body;
      expect(pending.items.map((r: Doc) => r.id)).toEqual([po1.id]);
      expect((await api(head).get('/my-work')).body.groups.find((g: Doc) => g.type === 'pur.po').items.map((i: Doc) => i.id)).toEqual([po1.id]);
      const a = await act(head, s, 'approve');
      expect(a.body).toMatchObject({ status: 'AU', authByName: 'Sample head' });
      po1 = a.body;
      expect(approvedEvents.map((e) => [e.event.poId, e.statusAtEvent])).toEqual([[po1.id, 'AU']]);
      expect(approvedEvents[0].event).toMatchObject({ docNo: po1.docNo, vendorId: v1, baseTotal: '424.8', lines: [{ itemId: oil, qty: '8', indentLineId: oilLine }] });
      expect(Number((await line(oilLine)).poAuthQty)).toBe(8);
      expect(await openPos(oil)).toEqual([{ itemId: oil, orderId: null, qty: 8 }]);
      expect(await openIndents(oil)).toEqual([{ itemId: oil, orderId: null, qty: 12 }]);
    });

    it('above the head\'s limit it moves to step 2; one person approves one step only', async () => {
      const c = await api(purchase).post('/purchase/orders', { docDate: '2026-07-27', vendorId: v2, lines: [{ itemId: seal, qty: 1000, rate: 18 }] });
      expect(c.body).toMatchObject({ grandTotal: '21240', baseTotal: '21240' });
      const s = (await act(purchase, c.body, 'submit')).body;
      expect(s.approvalStep).toBe(1);
      const n = (await act(head, s, 'approve')).body;
      expect(n).toMatchObject({ status: 'SB', approvalStep: 2, waitingFor: 'Final approver' });
      expect((await api(head).get('/my-work')).body.groups.find((g: Doc) => g.type === 'pur.po')).toBeUndefined();
      expect((await api(final).get('/my-work')).body.groups.find((g: Doc) => g.type === 'pur.po').items.map((i: Doc) => i.id)).toEqual([n.id]);
      expect((await act(head, n, 'approve')).body.code).toBe('MAKER_CHECKER');
      big = (await act(final, n, 'approve')).body;
      expect(big).toMatchObject({ status: 'AU', authByName: 'Sample final' });
    });

    it('the maker cannot approve or reject; reject needs a reason; a rejected PO is edited back to draft', async () => {
      const c = (await api(admin).post('/purchase/orders', { docDate: '2026-07-27', vendorId: v2, lines: [{ itemId: seal, qty: 1, rate: 18 }] })).body;
      const s = (await act(admin, c, 'submit')).body;
      expect((await act(admin, s, 'approve')).body.code).toBe('MAKER_CHECKER');
      expect((await act(admin, s, 'reject', { reason: 'Sample' })).body.code).toBe('MAKER_CHECKER');
      expect((await act(head, s, 'reject')).body.code).toBe('REASON_REQUIRED');
      const r = (await act(head, s, 'reject', { reason: 'Sample: wrong vendor' })).body;
      expect(r).toMatchObject({ status: 'RJ', reason: 'Sample: wrong vendor' });
      const e = await api(admin).put(`/purchase/orders/${r.id}`, bodyOf(r));
      expect(e.body.status).toBe('DR');
      expect((await act(admin, e.body, 'cancel', { reason: 'Sample: not needed' })).body.status).toBe('CN');
    });

    it('the indent closes when every line is on authorised POs', async () => {
      po3 = await submitAndApprove(po3);
      po2 = await submitAndApprove(po2);
      expect((await api(admin).get(`/purchase/indents/${indent.id}`)).body.status).toBe('CL');
      expect(await openIndents(oil)).toEqual([]);
      expect(await openPos(oil)).toEqual([{ itemId: oil, orderId: null, qty: 20 }]);
    });
  });

  describe('cancel', () => {
    it('refuses a PO with goods received, and a cancel without a reason or the key', async () => {
      const l = po1.lines[0].id;
      await t.prisma.purchaseOrderLine.update({ where: { id: l }, data: { grnQty: 5 } }); // as a GRN will
      expect(await openPos(oil)).toEqual([{ itemId: oil, orderId: null, qty: 15 }]);
      expect((await act(admin, po1, 'cancel', { reason: 'Sample' })).body.code).toBe('INVALID_STATUS');
      await t.prisma.purchaseOrderLine.update({ where: { id: l }, data: { grnQty: 0 } });
      expect((await act(admin, po3, 'cancel')).body.code).toBe('REASON_REQUIRED');
      expect((await act(purchase, po3, 'cancel', { reason: 'Sample' })).status).toBe(403);
    });

    it('gives the quantity back to the indent (reopened) and to Pending indents', async () => {
      const c = await act(admin, po3, 'cancel', { reason: 'Sample: vendor cannot supply' });
      expect(c.body).toMatchObject({ status: 'CN', reason: 'Sample: vendor cannot supply', cancelledByName: 'Sample admin' });
      expect(await line(oilLine)).toMatchObject({ poQty: expect.anything() });
      expect([Number((await line(oilLine)).poQty), Number((await line(oilLine)).poAuthQty)]).toEqual([8, 8]);
      expect((await api(admin).get(`/purchase/indents/${indent.id}`)).body.status).toBe('AU');
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entity: 'pur.indent', entityId: indent.id, action: 'REOPEN' } })).toBe(1);
      expect(await openPos(oil)).toEqual([{ itemId: oil, orderId: null, qty: 8 }]);
      expect(await openIndents(oil)).toEqual([{ itemId: oil, orderId: null, qty: 12 }]);
      expect((await api(purchase).get('/purchase/orders/pending-indents?on=2026-07-25')).body.items.find((l: Doc) => l.indentLineId === oilLine)).toMatchObject({ pending: 12, suggestedVendorId: v1 });
    });

    it('with every PO cancelled the indent can be cancelled, and the shortage list shows the need again; a new PO counts on order', async () => {
      po1 = (await act(admin, await po(po1.id), 'cancel', { reason: 'Sample' })).body;
      po2 = (await act(admin, await po(po2.id), 'cancel', { reason: 'Sample' })).body;
      const cur = (await api(admin).get(`/purchase/indents/${indent.id}`)).body;
      expect((await api(admin).post(`/purchase/indents/${indent.id}/cancel`, { rowVersion: cur.rowVersion, reason: 'Sample: replanned' })).body.status).toBe('CN');
      const before = (await api(purchase).get('/purchase/shortage?source=MIN_STOCK')).body.items.find((r: Doc) => r.itemId === oil);
      expect(before).toMatchObject({ onOrder: 0, onIndent: 0, shortage: 20, status: 'SHORT' });
      const p = (await api(purchase).post('/purchase/orders', { docDate: '2026-07-28', vendorId: v1, lines: [{ itemId: oil, qty: 5 }] })).body;
      expect(p.lines[0]).toMatchObject({ rate: '45' }); // the vendor price master's
      await submitAndApprove(p);
      const after = (await api(purchase).get('/purchase/shortage?source=MIN_STOCK')).body.items.find((r: Doc) => r.itemId === oil);
      expect(after).toMatchObject({ onOrder: 5, onIndent: 0, shortage: 15, status: 'SHORT' });
    });
  });

  describe('Purchase Lines View', () => {
    it('lists PO lines with ordered, received and pending, filters and export', async () => {
      const all = (await api(purchase).get('/purchase/po-lines')).body;
      expect(all.total).toBeGreaterThanOrEqual(6);
      const pend = (await api(purchase).get(`/purchase/po-lines?pendingOnly=true&vendorId=${v2}`)).body;
      expect(pend.items.map((r: Doc) => [r.docNo, r.itemCode, r.qty, r.grnQty, r.pending])).toEqual([[big.docNo, 'PO-SEAL', 1000, 0, 1000]]);
      expect(pend.summary).toMatchObject({ ordered: 1000, pending: 1000 });
      expect(pend.items[0].rate).toBe(18);
      const cancelled = (await api(purchase).get('/purchase/po-lines?status=CN')).body.items;
      expect(cancelled.every((r: Doc) => r.pending === 0)).toBe(true);
      expect(await xlsxHeader('/purchase/po-lines/export', purchase)).toEqual(expect.arrayContaining(['PO number', 'Vendor', 'Ordered', 'Received', 'Pending', 'Delivery date', 'Rate']));
      expect(await xlsxHeader('/purchase/po-lines/export', blind)).not.toContain('Rate');
    });

    it('a role hiding the purchase rate sees quantities, never money', async () => {
      const r = (await api(blind).get(`/purchase/orders/${big.id}`)).body;
      expect(r.lines[0].qty).toBe('1000');
      for (const k of ['grandTotal', 'baseTotal', 'taxTotal', 'subTotal', 'taxSummary']) expect(r[k]).toBeUndefined();
      for (const k of ['rate', 'netRate', 'amount', 'igstAmount']) expect(r.lines[0][k]).toBeUndefined();
      expect((await api(blind).get('/purchase/orders')).body.items.every((x: Doc) => x.grandTotal === undefined)).toBe(true);
      expect((await api(blind).get('/purchase/po-lines')).body.items.every((x: Doc) => x.rate === undefined && x.amount === undefined)).toBe(true);
    });
  });

  describe('scope and isolation', () => {
    it('lists and opens POs in the working branch and year only', async () => {
      expect((await api(admin, 'WK').get(`/purchase/orders/${big.id}`)).status).toBe(404);
      expect((await api(admin, 'WK').get('/purchase/orders')).body.total).toBe(0);
      expect((await api(admin, 'WK').get('/purchase/orders/pending-indents')).body.total).toBe(0);
      expect((await api(admin, 'WK').get('/purchase/po-lines')).body.total).toBe(0);
      expect((await api(admin, 'HO', '2728').get(`/purchase/orders/${big.id}`)).status).toBe(404);
      expect((await api(admin, 'HO', '2728').get('/purchase/orders')).body.total).toBe(0);
      expect((await api(wkOnly, 'HO').get('/purchase/orders')).body.code).toBe('BRANCH_NOT_ALLOWED');
      expect((await act(admin, { ...big }, 'cancel', { reason: 'x' }).set('X-Branch', 'WK')).status).toBe(404);
    });

    it('another company sees nothing and cannot use this company\'s vendors, POs, prices or indent lines', async () => {
      expect((await api(other).get(`/purchase/orders/${big.id}`)).status).toBe(404);
      expect((await api(other).get('/purchase/orders')).body.total).toBe(0);
      expect((await api(other).get('/purchase/po-lines')).body.total).toBe(0);
      expect((await api(other).put(`/purchase/orders/${big.id}`, bodyOf(big))).status).toBe(404);
      expect((await api(other).post(`/purchase/orders/${big.id}/approve`, { rowVersion: big.rowVersion })).status).toBe(404);
      expect((await api(other).post('/purchase/orders', { docDate: '2026-07-26', vendorId: v1, lines: [{ itemId: oil, qty: 1 }] })).status).toBe(404);
      expect((await api(other).post('/purchase/orders/from-indents', { lines: [{ indentLineId: sealLine, vendorId: v2 }] })).status).toBe(404);
      const priceId = (await t.prisma.vendorPrice.findFirstOrThrow({ where: { tenantId: co.id } })).id;
      expect((await api(other).get(`/masters/vendor-prices/${priceId}`)).status).toBe(404);
      expect((await api(other).get('/masters/vendor-prices')).body.total).toBe(0);
    });
  });
});
