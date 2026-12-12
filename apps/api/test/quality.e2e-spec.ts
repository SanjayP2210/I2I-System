import { EventEmitter2 } from '@nestjs/event-emitter';
import { QC_ACCEPTED, QC_REJECTED } from '@erp/shared';
import type { QcDecidedEvent } from '../src/quality/qc-inward.service';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 3e: QC Inward (GAM) from a GRN on QC hold (accepted plus rejected = inspected, partial inspection, reasons,
 * rejected-stock location), stock moves between types on approval (rejected stock never usable), QC By differs from
 * Auth By, qc.accepted and qc.rejected after the commit, rejection memo with approval, return gate pass clearing the
 * rejected balance, the buyer's reopen on the PO by decision only, the shortage list showing a rejection, rejection
 * reasons, QC Pending, supplier rejection summary, My work, stale rowVersion, branch and year scope, hidden rates and
 * tenant isolation. Sample data only.
 */
describe('QC inward and rejection (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let stores: string;
  let quality: string;
  let buyer: string;
  let checker: string;
  let blind: string;
  let wkOnly: string;
  let other: string;
  let vendor: string;
  let gear: string;
  let main: string;
  let rej: string;
  let good: string;
  let dim: string;
  let orderId: string;
  let poId: string;
  let gearLine: string;
  let grn: Doc;
  let gam1: Doc;
  let memo: Doc;
  const events: { name: string; e: QcDecidedEvent; status?: string }[] = [];

  type Doc = { id: string; rowVersion: number; [k: string]: any };
  const H = (token: string, branch = 'HO', fy = '2627') => ({ ...bearer(token), 'X-Branch': branch, 'X-FY': fy });
  const api = (token: string, branch?: string, fy?: string) => ({
    get: (p: string) => t.http().get(`/api/v1${p}`).set(H(token, branch, fy)),
    post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H(token, branch, fy)).send(b),
    put: (p: string, b: object) => t.http().put(`/api/v1${p}`).set(H(token, branch, fy)).send(b),
  });
  const act = (token: string, path: string, d: Doc, action: string, body: Record<string, unknown> = {}) => api(token).post(`${path}/${d.id}/${action}`, { rowVersion: d.rowVersion, ...body });
  const bucket = async (stockType: string, locationId?: string | null) => {
    const s = await t.prisma.stockLedger.aggregate({ where: { tenantId: co.id, itemId: gear, stockType, ...(locationId !== undefined ? { locationId } : {}) }, _sum: { qtyIn: true, qtyOut: true } });
    return Number(s._sum.qtyIn ?? 0) - Number(s._sum.qtyOut ?? 0);
  };
  const shortageRow = async () => (await api(buyer).get(`/purchase/shortage?orderId=${orderId}`)).body.items.find((r: Doc) => r.itemId === gear);
  const gam = (lines: object[], over: Record<string, unknown> = {}) => ({ docDate: '2026-07-22', grnId: grn.id, rejectedLocationId: rej, refNo: 'QC-REF-1', lines, ...over });

  beforeAll(async () => {
    t = await createTestApp();
    for (const name of [QC_ACCEPTED, QC_REJECTED]) {
      t.app.get(EventEmitter2).on(name, async (e: QcDecidedEvent) => { events.push({ name, e, status: (await t.prisma.qcInward.findUnique({ where: { id: e.qcInwardId } }))?.status }); });
    }
    co = await makeTenant(t.prisma, 'QC Co');
    const wk = await t.prisma.branch.create({ data: { tenantId: co.id, code: 'WK', name: 'Sample Works' } });
    await t.prisma.userBranch.create({ data: { tenantId: co.id, userId: co.admin.id, branchId: wk.id } });
    await t.prisma.financialYear.create({ data: { tenantId: co.id, code: '2728', startDate: new Date('2027-04-01'), endDate: new Date('2028-03-31') } });
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    stores = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.stores], 'stores'))).accessToken;
    quality = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.quality], 'quality'))).accessToken;
    buyer = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.purchase], 'buyer'))).accessToken;
    const head = await makeRole(t.prisma, co.id, [
      'sto.grn.view', 'sto.grn.approve', 'sto.gate_pass.view', 'sto.gate_pass.approve', 'sto.gate_pass.cancel',
      'qc.inward.view', 'qc.inward.approve', 'qc.inward.cancel', 'qc.rejection_memo.view', 'qc.rejection_memo.approve',
    ], { name: 'Works Head' });
    checker = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [head], 'checker'))).accessToken;
    const noCost = await makeRole(t.prisma, co.id, ['qc.inward.view', 'qc.rejection_memo.view'], { name: 'No cost', hidden: ['purchase_rate'] });
    blind = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [noCost], 'blind'))).accessToken;
    wkOnly = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.adminRoleId], 'wkonly', [wk.id]))).accessToken;
    const oc = await makeTenant(t.prisma, 'Other QC Co');
    other = (await signIn(t, oc.code, oc.admin)).accessToken;

    vendor = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'V-GEAR', name: 'Sample Gear Supplier', type: 'VENDOR' } })).id;
    const buyerParty = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-QC', name: 'Sample Pump Buyer', type: 'CUSTOMER' } })).id;
    const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
    const hsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '84139190', description: 'Sample pump parts', taxId: tax18.id } });
    const pump = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'QC-PUMP', name: 'Sample Pump Model Q', uomId: co.uomId, hsnId: hsn.id } })).id;
    gear = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'QC-GEAR', name: 'Sample Spur Gear', uomId: co.uomId, hsnId: hsn.id, purchaseRate: 250 } })).id;
    main = (await t.prisma.godown.create({ data: { tenantId: co.id, branchId: co.branchId, code: 'QC-MAIN', name: 'Sample Main Store' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { godownDefaultId: main } });
    const bin = (await t.prisma.locationType.findFirstOrThrow({ where: { tenantId: co.id, code: 'BIN' } })).id;
    good = (await t.prisma.location.create({ data: { tenantId: co.id, godownId: main, locationTypeId: bin, code: 'A1', name: 'Sample Bin A1' } })).id;
    rej = (await t.prisma.location.create({ data: { tenantId: co.id, godownId: main, locationTypeId: bin, code: 'REJ', name: 'Sample Rejected Bay', isRejected: true } })).id;
    dim = (await t.prisma.rejectionReason.findFirstOrThrow({ where: { tenantId: co.id, code: 'DIM' } })).id;
    // An open order for one pump whose order BOM needs 10 gears, and its authorised PO for the 10 gears.
    const order = await t.prisma.order.create({
      data: {
        tenantId: co.id, branchId: co.branchId, fyCode: '2627', docNo: 'SMP/HO/OP/00001/2627', docDate: new Date('2026-07-01'), partyId: buyerParty, status: 'A',
        lines: { create: [{ tenantId: co.id, seq: 1, itemId: pump, uomId: co.uomId, hsnId: hsn.id, gstRate: 18, qty: 1, listRate: 50000, rate: 50000, amount: 50000 }] },
        orderBom: { create: { tenantId: co.id, lines: { create: [{ tenantId: co.id, seq: 1, productItemId: pump, itemId: gear, qty: 10, uomId: co.uomId }] } } },
      },
    });
    orderId = order.id;
    const po = await t.prisma.purchaseOrder.create({
      data: {
        tenantId: co.id, branchId: co.branchId, fyCode: '2627', docNo: 'SMP/HO/G/POI/2627/0001', docDate: new Date('2026-07-02'), vendorId: vendor, orderId, status: 'AU', baseTotal: 2500, grandTotal: 2500,
        lines: { create: [{ tenantId: co.id, seq: 1, itemId: gear, uomId: co.uomId, qty: 10, rate: 250, netRate: 250, amount: 2500 }] },
      },
      include: { lines: true },
    });
    poId = po.id;
    gearLine = po.lines[0].id;
    // Stores receives the 10 gears into bin A1 on QC hold.
    const d = await api(stores).post('/stores/grn', { docDate: '2026-07-20', voucher: 'GRN', vendorId: vendor, godownId: main, refNo: 'INV-S-201', lines: [{ itemId: gear, receivedQty: 10, poLineId: gearLine, locationId: good }] });
    expect(d.status).toBe(201);
    const s = await act(stores, '/stores/grn', d.body, 'submit');
    grn = (await act(checker, '/stores/grn', s.body, 'approve')).body;
    expect(grn.status).toBe('AU');
  });
  afterAll(() => t.close());

  describe('before QC', () => {
    it('the goods wait on QC hold, show on QC Pending, and the shortage list counts them as on order (not short)', async () => {
      expect(await bucket('QC_HOLD')).toBe(10);
      const p = await api(quality).get('/quality/pending');
      expect(p.status).toBe(200);
      expect(p.body.items.map((r: Doc) => [r.docNo, r.itemCode, r.pending])).toEqual([[grn.docNo, 'QC-GEAR', 10]]);
      expect(await shortageRow()).toMatchObject({ required: 10, stock: 0, onOrder: 10, shortage: 0 });
    });

    it('from-grn gives the lines waiting for QC and the godown\'s rejected-stock locations', async () => {
      const r = await api(quality).get(`/quality/inward/from-grn/${grn.id}`);
      expect(r.status).toBe(200);
      expect(r.body.lines.map((l: Doc) => [l.item.code, l.waiting])).toEqual([['QC-GEAR', 10]]);
      expect(r.body.rejectedLocations.map((l: Doc) => l.code)).toEqual(['REJ']);
    });
  });

  describe('GAM rules', () => {
    const line = () => grn.lines[0].id;
    it('refuses more than waits, a rejection without a reason, and rejected goods outside a rejected-stock location', async () => {
      const over = await api(quality).post('/quality/inward', gam([{ grnLineId: line(), acceptedQty: 8, rejectedQty: 3, rejectionReasonId: dim }]));
      expect([over.status, over.body.code]).toEqual([400, 'QC_ABOVE_PENDING']);
      const noReason = await api(quality).post('/quality/inward', gam([{ grnLineId: line(), acceptedQty: 5, rejectedQty: 4 }]));
      expect([noReason.status, noReason.body.code]).toEqual([400, 'REASON_REQUIRED']);
      const goodBin = await api(quality).post('/quality/inward', gam([{ grnLineId: line(), acceptedQty: 5, rejectedQty: 4, rejectionReasonId: dim }], { rejectedLocationId: good }));
      expect([goodBin.status, goodBin.body.code]).toEqual([400, 'LOCATION_NOT_REJECTED']);
      const noBin = await api(quality).post('/quality/inward', gam([{ grnLineId: line(), acceptedQty: 5, rejectedQty: 4, rejectionReasonId: dim }], { rejectedLocationId: null }));
      expect([noBin.status, noBin.body.code]).toEqual([400, 'REJECTED_LOCATION_REQUIRED']);
      const zero = await api(quality).post('/quality/inward', gam([{ grnLineId: line(), acceptedQty: 0, rejectedQty: 0 }]));
      expect([zero.status, zero.body.code]).toEqual([400, 'INVALID_QTY']);
    });

    it('an inactive reason is refused; only Admin and Quality keep the reason master', async () => {
      const r = await api(quality).post('/quality/rejection-reasons', { code: 'burr', name: 'Burr on teeth', isActive: false });
      expect(r.status).toBe(201);
      expect(r.body.code).toBe('BURR');
      expect((await api(quality).post('/quality/rejection-reasons', { code: 'BURR', name: 'Again' })).body.code).toBe('CODE_TAKEN');
      expect((await api(stores).post('/quality/rejection-reasons', { code: 'X1', name: 'Stores cannot' })).status).toBe(403);
      expect((await api(admin).get('/quality/rejection-reasons?active=true')).body.items.map((x: Doc) => x.code)).toContain('DIM');
      const bad = await api(quality).post('/quality/inward', gam([{ grnLineId: line(), acceptedQty: 5, rejectedQty: 4, rejectionReasonId: r.body.id }]));
      expect([bad.status, bad.body.code]).toEqual([400, 'REASON_INACTIVE']);
    });

    it('partial inspection: numbers {T}/{B}/QC/nnnnn/{FY}; a second GAM cannot inspect what a draft already holds', async () => {
      const d = await api(quality).post('/quality/inward', gam([{ grnLineId: line(), acceptedQty: 5, rejectedQty: 4, rejectionReasonId: dim, remarks: 'Teeth oversize' }]));
      expect(d.status).toBe(201);
      expect(d.body).toMatchObject({ docNo: `${co.code}/HO/QC/00001/2627`, status: 'DR', vendorId: vendor, godownId: main, totalQty: '9', totalAccepted: '5', totalRejected: '4', totalValue: '2250' });
      expect(d.body.lines[0]).toMatchObject({ grnQty: '10', inspectedQty: '9', stockType: 'QC_HOLD', locationId: good });
      gam1 = d.body;
      const second = await api(quality).post('/quality/inward', gam([{ grnLineId: line(), acceptedQty: 2, rejectedQty: 0 }]));
      expect([second.status, second.body.code]).toEqual([400, 'QC_ABOVE_PENDING']);
    });

    it('a stale rowVersion is refused', async () => {
      const s = await act(quality, '/quality/inward', gam1, 'submit');
      expect(s.status).toBe(200);
      expect(s.body.qcBy).toBeTruthy();
      // Submitting again is refused for its status (checked before the version): it is already submitted.
      expect((await act(quality, '/quality/inward', gam1, 'submit')).body.code).toBe('INVALID_STATUS');
      // An action the status allows, sent with the version from before the submit, is refused as stale and changes nothing.
      const stale = await act(checker, '/quality/inward', gam1, 'reject', { reason: 'Sample: stale screen' });
      expect([stale.status, stale.body.code]).toEqual([409, 'VERSION_CONFLICT']);
      expect((await api(quality).get(`/quality/inward/${gam1.id}`)).body).toMatchObject({ status: 'SB', rowVersion: s.body.rowVersion });
      gam1 = s.body;
    });
  });

  describe('maker-checker and approval', () => {
    it('QC By cannot approve or reject the GAM; GAMs waiting for me shows it to the checker only', async () => {
      const rj = await act(quality, '/quality/inward', gam1, 'reject', { reason: 'self' });
      expect(rj.status).toBe(403); // Quality has no approve right; the admin's own GAM below shows MAKER_CHECKER
      expect((await act(quality, '/quality/inward', gam1, 'approve')).status).toBe(403); // no approve right
      const work = await api(checker).get('/my-work');
      expect(work.body.groups.find((g: Doc) => g.type === 'qc.inward')?.items.map((i: Doc) => i.number)).toEqual([gam1.docNo]);
      expect((await api(quality).get('/my-work')).body.groups.find((g: Doc) => g.type === 'qc.inward')).toBeUndefined();
    });

    it('Auth By approves: accepted to fresh stock, rejected to rejected stock; GRN lines filled; a draft memo; events after the commit', async () => {
      const a = await act(checker, '/quality/inward', gam1, 'approve');
      expect(a.status).toBe(200);
      expect(a.body.status).toBe('AU');
      expect(a.body.authBy).not.toBe(a.body.qcBy);
      gam1 = a.body;
      expect(await bucket('QC_HOLD')).toBe(1);
      expect(await bucket('FRESH', good)).toBe(5);
      expect(await bucket('REJECTED', rej)).toBe(4);
      const g = (await api(stores).get(`/stores/grn/${grn.id}`)).body;
      expect(g.lines[0]).toMatchObject({ qcAcceptedQty: '5', qcRejectedQty: '4', qcPending: 1, billableQty: 5 });
      expect(gam1.rejectionMemos).toHaveLength(1);
      expect(events.map((x) => [x.name, x.status, x.e.lines.map((l) => l.qty)])).toEqual([[QC_ACCEPTED, 'AU', ['5']], [QC_REJECTED, 'AU', ['4']]]);
      expect(events[1].e.lines[0].memoId).toBe(gam1.rejectionMemos[0].id);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entity: 'qc.inward', entityId: gam1.id, action: 'POST' } })).toBe(1);
    });

    it('rejected stock is never usable: a gate pass cannot take more than the accepted goods', async () => {
      const gp = await api(stores).post('/stores/gate-passes', { docDate: '2026-07-23', kind: 'NGP', partyId: vendor, godownId: main, lines: [{ itemId: gear, qty: 6 }] });
      const s = await act(stores, '/stores/gate-passes', gp.body, 'submit');
      const a = await act(checker, '/stores/gate-passes', s.body, 'approve');
      expect(a.status).toBe(400);
      expect(a.body.code).toMatch(/STOCK_NOT_AVAILABLE/);
      const st = (await api(admin).get(`/stores/stock-statement?itemId=${gear}`)).body.items;
      expect(st.find((r: Doc) => r.stockType === 'REJECTED')).toMatchObject({ qty: 4, usable: false, locationCode: 'REJ' });
    });

    it('the shortage list shows the rejection: the order is short again by the rejected quantity', async () => {
      expect(await shortageRow()).toMatchObject({ required: 10, stock: 5, onOrder: 1, shortage: 4, status: 'SHORT' });
    });

    it('QC Pending shrinks as QC is done; the rest is inspected on a second GAM', async () => {
      expect((await api(quality).get('/quality/pending')).body.items.map((r: Doc) => r.pending)).toEqual([1]);
      const d = await api(admin).post('/quality/inward', gam([{ grnLineId: grn.lines[0].id, acceptedQty: 1, rejectedQty: 0 }], { rejectedLocationId: null }));
      expect(d.status).toBe(201);
      const s = await act(admin, '/quality/inward', d.body, 'submit');
      const own = await act(admin, '/quality/inward', s.body, 'approve');
      expect([own.status, own.body.code]).toEqual([403, 'MAKER_CHECKER']);
      const rj = await act(admin, '/quality/inward', s.body, 'reject', { reason: 'self' });
      expect([rj.status, rj.body.code]).toEqual([403, 'MAKER_CHECKER']);
      expect((await act(checker, '/quality/inward', s.body, 'approve')).body.status).toBe('AU');
      expect((await api(quality).get('/quality/pending')).body.total).toBe(0);
      expect(await bucket('QC_HOLD')).toBe(0);
      expect(await shortageRow()).toMatchObject({ stock: 6, onOrder: 0, shortage: 4 });
    });
  });

  describe('rejection memo, reopen and return', () => {
    it('the memo carries vendor, item, quantity and reason, numbered RJM; approval by another user', async () => {
      memo = (await api(quality).get(`/quality/rejection-memos/${gam1.rejectionMemos[0].id}`)).body;
      expect(memo).toMatchObject({ docNo: `${co.code}/HO/RJM/00001/2627`, status: 'DR', vendorId: vendor, itemId: gear, qty: '4', rejectionReasonId: dim, poLineId: gearLine, locationId: rej });
      const s = await act(quality, '/quality/rejection-memos', memo, 'submit');
      expect(s.status).toBe(200);
      expect((await act(checker, '/quality/rejection-memos', s.body, 'approve')).body.status).toBe('AU');
      memo = (await api(quality).get(`/quality/rejection-memos/${memo.id}`)).body;
      expect(memo.pendingReturn).toBe(4);
    });

    it('reopen on PO is the buyer\'s decision only: nothing reopened by QC, and Quality cannot do it', async () => {
      const pl = await t.prisma.purchaseOrderLine.findUniqueOrThrow({ where: { id: gearLine }, include: { doc: true } });
      expect([Number(pl.grnQty), Number(pl.reopenedQty), pl.doc.status]).toEqual([10, 0, 'CL']);
      expect((await act(quality, '/quality/rejection-memos', memo, 'reopen-po', { reason: 'Replacement' })).status).toBe(403);
      expect((await act(buyer, '/quality/rejection-memos', memo, 'reopen-po', { reason: ' ' })).body.code).toBe('REASON_REQUIRED');
      expect((await act(buyer, '/quality/rejection-memos', memo, 'reopen-po', { reason: 'x', qty: 5 })).body.code).toBe('INVALID_QTY');
    });

    it('the buyer reopens the rejected quantity: the PO opens again and the shortage list sees it on order', async () => {
      const r = await act(buyer, '/quality/rejection-memos', memo, 'reopen-po', { reason: 'Vendor sends replacement gears' });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ reopenedQty: '4', reopenReason: 'Vendor sends replacement gears' });
      memo = r.body;
      const pl = await t.prisma.purchaseOrderLine.findUniqueOrThrow({ where: { id: gearLine }, include: { doc: true } });
      expect([Number(pl.grnQty), Number(pl.reopenedQty), pl.doc.status]).toEqual([6, 4, 'AU']);
      expect(await shortageRow()).toMatchObject({ stock: 6, onOrder: 4, shortage: 0 });
      expect((await api(stores).get(`/stores/grn/pending-po?vendorId=${vendor}`)).body.items.map((x: Doc) => x.pending)).toEqual([4]);
      expect((await act(buyer, '/quality/rejection-memos', memo, 'reopen-po', { reason: 'again' })).body.code).toBe('INVALID_STATUS');
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: poId, action: 'REOPEN_QTY' } })).toBe(1);
    });

    it('a return gate pass sends the rejected goods back and clears the rejected balance; the memo closes', async () => {
      const big = await api(stores).post(`/quality/rejection-memos/${memo.id}/return-gate-pass`, { docDate: '2026-07-24', qty: 5 });
      expect([big.status, big.body.code]).toEqual([400, 'RETURN_ABOVE_REJECTED']);
      expect((await api(quality).post(`/quality/rejection-memos/${memo.id}/return-gate-pass`, {})).status).toBe(403);
      const d = await api(stores).post(`/quality/rejection-memos/${memo.id}/return-gate-pass`, { docDate: '2026-07-24', vehicleNo: 'GJ01CD5678' });
      expect(d.status).toBe(201);
      expect(d.body).toMatchObject({ kind: 'NGP', status: 'DR', partyId: vendor, rejectionMemoId: memo.id, voucherType: { code: 'RTV' }, totalQty: '4' });
      expect(d.body.lines[0]).toMatchObject({ itemId: gear, qty: '4', locationId: rej });
      expect((await api(stores).post(`/quality/rejection-memos/${memo.id}/return-gate-pass`, {})).body.code).toBe('INVALID_STATUS'); // all 4 already on the draft pass
      expect((await api(stores).put(`/stores/gate-passes/${d.body.id}`, { rowVersion: d.body.rowVersion, docDate: '2026-07-24', kind: 'NGP', partyId: vendor, godownId: main, lines: [{ itemId: gear, qty: 1 }] })).body.code).toBe('RETURN_PASS_FIXED');
      const s = await act(stores, '/stores/gate-passes', d.body, 'submit');
      const a = await act(checker, '/stores/gate-passes', s.body, 'approve');
      expect(a.status).toBe(200);
      expect(a.body.status).toBe('AU');
      expect(await bucket('REJECTED')).toBe(0);
      expect(await bucket('FRESH')).toBe(6);
      const m = (await api(quality).get(`/quality/rejection-memos/${memo.id}`)).body;
      expect(m).toMatchObject({ status: 'CL', returnedQty: '4', pendingReturn: 0 });
      expect(m.gatePasses.map((g: Doc) => g.status)).toEqual(['AU']);
    });

    it('the GAM can no longer be cancelled once its rejected goods went back', async () => {
      const c = await act(checker, '/quality/inward', gam1, 'cancel', { reason: 'wrong GRN' });
      expect([c.status, c.body.code]).toEqual([400, 'INVALID_STATUS']);
    });

    it('every rejection is stored against the supplier: summary by vendor, item and reason, with export', async () => {
      const r = await api(quality).get(`/quality/rejection-memos/supplier-summary?vendorId=${vendor}`);
      expect(r.status).toBe(200);
      expect(r.body.items).toEqual([expect.objectContaining({ vendorCode: 'V-GEAR', itemCode: 'QC-GEAR', reasonCode: 'DIM', rejections: 1, qty: 4, returnedQty: 4, value: 1000 })]);
      expect((await api(blind).get('/quality/rejection-memos/supplier-summary')).body.items[0].value).toBeUndefined();
      expect((await api(quality).get('/quality/rejection-memos/supplier-summary/export')).status).toBe(200);
      expect((await api(blind).get('/quality/rejection-memos/supplier-summary/export')).status).toBe(403);
    });
  });

  describe('scope and isolation', () => {
    it('hides rates from a role that hides the purchase rate', async () => {
      const r = (await api(blind).get(`/quality/inward/${gam1.id}`)).body;
      expect(r.totalValue).toBeUndefined();
      expect(r.lines[0].rate).toBeUndefined();
      expect((await api(blind).get(`/quality/rejection-memos/${memo.id}`)).body.amount).toBeUndefined();
    });

    it('branch and year scope', async () => {
      expect((await api(wkOnly, 'WK').get(`/quality/inward/${gam1.id}`)).status).toBe(404);
      expect((await api(admin, 'HO', '2728').get(`/quality/inward/${gam1.id}`)).status).toBe(404);
      expect((await api(admin, 'HO', '2728').get('/quality/inward')).body.total).toBe(0);
      expect((await api(wkOnly, 'HO').get('/quality/inward')).status).toBe(403);
    });

    it('another company sees nothing', async () => {
      expect((await api(other).get(`/quality/inward/${gam1.id}`)).status).toBe(404);
      expect((await api(other).get(`/quality/rejection-memos/${memo.id}`)).status).toBe(404);
      expect((await api(other).get('/quality/inward')).body.total).toBe(0);
      expect((await api(other).get(`/quality/inward/from-grn/${grn.id}`)).status).toBe(404);
      expect((await api(other).post(`/quality/rejection-memos/${memo.id}/reopen-po`, { rowVersion: memo.rowVersion, reason: 'x' })).status).toBe(404);
      expect((await api(other).get('/quality/rejection-reasons')).body.items.map((x: Doc) => x.code)).not.toContain('BURR');
    });
  });
});
