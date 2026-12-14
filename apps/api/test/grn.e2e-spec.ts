import { EventEmitter2 } from '@nestjs/event-emitter';
import { GRN_POSTED } from '@erp/shared';
import type { GrnPostedEvent } from '../src/stores/grn.service';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 3d: gate passes (RGP and NGP with their own series, stock out through the voucher type, refused beyond usable
 * stock, returns tracked through return gate pass GRNs, cancel) and GRNs (PO receipt and close, over-receipt refused
 * unless the company tolerance allows it, GRN without a PO needs a reason, QC hold stock not dispatchable, grn.posted
 * after the commit, cancel refused once QC acted), maker-checker, My work, stale rowVersion, branch and year scope,
 * hidden rates and tenant isolation. Sample data only.
 */
describe('Gate pass and GRN (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let stores: string;
  let checker: string;
  let blind: string;
  let other: string;
  let wkOnly: string;
  let vendor: string;
  let jobWorker: string;
  let buyer: string;
  let bolt: string;
  let gear: string;
  let main: string;
  let poId: string;
  let boltLine: string;
  let gearLine: string;
  const events: { e: GrnPostedEvent; status?: string }[] = [];

  type Doc = { id: string; rowVersion: number; [k: string]: any };
  const H = (token: string, branch = 'HO', fy = '2627') => ({ ...bearer(token), 'X-Branch': branch, 'X-FY': fy });
  const api = (token: string, branch?: string, fy?: string) => ({
    get: (p: string) => t.http().get(`/api/v1${p}`).set(H(token, branch, fy)),
    post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H(token, branch, fy)).send(b),
    put: (p: string, b: object) => t.http().put(`/api/v1${p}`).set(H(token, branch, fy)).send(b),
  });
  const act = (token: string, path: string, d: Doc, action: string, body: Record<string, unknown> = {}) => api(token).post(`${path}/${d.id}/${action}`, { rowVersion: d.rowVersion, ...body });
  const grnBody = (lines: object[], over: Record<string, unknown> = {}) => ({ docDate: '2026-07-20', voucher: 'GRN', vendorId: vendor, godownId: main, refNo: 'INV-S-101', gateEntryNo: 'GE-7', vehicleNo: 'GJ01AB1234', lines, ...over });
  /** Stores raises and submits; the checker approves (posts). */
  const received = async (lines: object[], over: Record<string, unknown> = {}): Promise<Doc> => {
    const d = await api(stores).post('/stores/grn', grnBody(lines, over));
    expect(d.status).toBe(201);
    const s = await act(stores, '/stores/grn', d.body, 'submit');
    expect(s.status).toBe(200);
    const a = await act(checker, '/stores/grn', s.body, 'approve');
    expect(a.status).toBe(200);
    expect(a.body.status).toBe('AU');
    return a.body;
  };
  const bucket = async (itemId: string, stockType: string) => {
    const s = await t.prisma.stockLedger.aggregate({ where: { tenantId: co.id, itemId, stockType }, _sum: { qtyIn: true, qtyOut: true } });
    return Number(s._sum.qtyIn ?? 0) - Number(s._sum.qtyOut ?? 0);
  };

  beforeAll(async () => {
    t = await createTestApp();
    t.app.get(EventEmitter2).on(GRN_POSTED, async (e: GrnPostedEvent) => { events.push({ e, status: (await t.prisma.grn.findUnique({ where: { id: e.grnId } }))?.status }); });
    co = await makeTenant(t.prisma, 'GRN Co');
    const wk = await t.prisma.branch.create({ data: { tenantId: co.id, code: 'WK', name: 'Sample Works' } });
    await t.prisma.userBranch.create({ data: { tenantId: co.id, userId: co.admin.id, branchId: wk.id } });
    await t.prisma.financialYear.create({ data: { tenantId: co.id, code: '2728', startDate: new Date('2027-04-01'), endDate: new Date('2028-03-31') } });
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    stores = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.stores], 'stores'))).accessToken;
    const checkerRole = await makeRole(t.prisma, co.id, [
      'sto.grn.view', 'sto.grn.approve', 'sto.grn.cancel', 'sto.gate_pass.view', 'sto.gate_pass.approve', 'sto.gate_pass.cancel', 'dis.challan.view', 'dis.challan.approve',
    ], { name: 'Stores Head' });
    checker = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [checkerRole], 'checker'))).accessToken;
    const noCost = await makeRole(t.prisma, co.id, ['sto.grn.view', 'sto.grn.create', 'sto.grn.export'], { name: 'No cost', hidden: ['purchase_rate'] });
    blind = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [noCost], 'blind'))).accessToken;
    wkOnly = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.adminRoleId], 'wkonly', [wk.id]))).accessToken;
    const oc = await makeTenant(t.prisma, 'Other GRN Co');
    other = (await signIn(t, oc.code, oc.admin)).accessToken;

    vendor = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'V-BOLT', name: 'Sample Fasteners Supplier', type: 'VENDOR' } })).id;
    jobWorker = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'V-JOB', name: 'Sample Plating Job Worker', type: 'VENDOR' } })).id;
    const gujarat = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '24' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId: gujarat, gstin: '24AAACS1234F1Z5' } });
    buyer = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-GRN', name: 'Sample Buyer', type: 'CUSTOMER', stateId: gujarat } })).id;
    bolt = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'GR-BOLT', name: 'Sample Hex Bolt', uomId: co.uomId, purchaseRate: 4 } })).id;
    gear = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'GR-GEAR', name: 'Sample Spur Gear', uomId: co.uomId, purchaseRate: 250 } })).id;
    main = (await t.prisma.godown.create({ data: { tenantId: co.id, branchId: co.branchId, code: 'GR-MAIN', name: 'Sample Main Store' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { godownDefaultId: main } });
    // An authorised PO (made in 3c's flow; here written directly): bolt 100 at 4, gear 10 at 250.
    const po = await t.prisma.purchaseOrder.create({
      data: {
        tenantId: co.id, branchId: co.branchId, fyCode: '2627', docNo: 'SMP/HO/G/POI/2627/0001', docDate: new Date('2026-07-01'), vendorId: vendor, status: 'AU', baseTotal: 2900, grandTotal: 2900,
        lines: { create: [
          { tenantId: co.id, seq: 1, itemId: bolt, uomId: co.uomId, qty: 100, rate: 4, netRate: 4, amount: 400 },
          { tenantId: co.id, seq: 2, itemId: gear, uomId: co.uomId, qty: 10, rate: 250, netRate: 250, amount: 2500 },
        ] },
      },
      include: { lines: true },
    });
    poId = po.id;
    boltLine = po.lines.find((l) => l.itemId === bolt)!.id;
    gearLine = po.lines.find((l) => l.itemId === gear)!.id;
  });
  afterAll(() => t.close());

  describe('GRN against a PO', () => {
    let first: Doc;

    it('Pending PO items lists the vendor\'s open PO lines', async () => {
      const r = await api(stores).get(`/stores/grn/pending-po?vendorId=${vendor}`);
      expect(r.status).toBe(200);
      expect(r.body.items.map((x: Doc) => [x.itemCode, x.pending])).toEqual([['GR-BOLT', 100], ['GR-GEAR', 10]]);
    });

    it('only Stores (sto.grn.create) raises a GRN: Purchase cannot', async () => {
      const purchase = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.purchase], 'buyer'))).accessToken;
      expect((await api(purchase).post('/stores/grn', grnBody([{ itemId: bolt, receivedQty: 1, poLineId: boltLine }]))).status).toBe(403);
    });

    it('numbers {T}/{B}/GR/{FY}/nnnnn, takes the PO rate and keeps the PO pending after each line', async () => {
      const d = await api(stores).post('/stores/grn', grnBody([{ itemId: bolt, receivedQty: 62, rejectedQty: 2, poLineId: boltLine, rate: 99 }]));
      expect(d.status).toBe(201);
      expect(d.body.docNo).toBe(`${co.code}/HO/GR/2627/00001`);
      expect(d.body).toMatchObject({ status: 'DR', poId, totalReceived: '62', totalRejected: '2', totalQty: '60', totalAmount: '240' });
      expect(d.body.lines[0]).toMatchObject({ qty: '60', rate: '4', pendingQty: '40', stockType: 'QC_HOLD' });
      first = d.body;
    });

    it('refuses over-receipt beyond the PO quantity, counting draft GRNs too', async () => {
      const over = await api(stores).post('/stores/grn', grnBody([{ itemId: bolt, receivedQty: 41, poLineId: boltLine }]));
      expect(over.status).toBe(400);
      expect(over.body.code).toBe('OVER_RECEIPT');
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, action: 'OVER_RECEIPT_REFUSED' } })).toBe(1);
    });

    it('a stale rowVersion is refused', async () => {
      const s = await act(stores, '/stores/grn', first, 'submit');
      expect(s.status).toBe(200);
      // Submitting again is refused for its status (checked before the version): it is already submitted.
      expect((await act(stores, '/stores/grn', first, 'submit')).body.code).toBe('INVALID_STATUS');
      // An action the status allows, sent with the version from before the submit, is refused as stale and changes nothing.
      const stale = await act(checker, '/stores/grn', first, 'reject', { reason: 'Sample: stale screen' });
      expect([stale.status, stale.body.code]).toEqual([409, 'VERSION_CONFLICT']);
      expect((await api(stores).get(`/stores/grn/${first.id}`)).body).toMatchObject({ status: 'SB', rowVersion: s.body.rowVersion });
      first = s.body;
    });

    it('maker-checker: the entry user cannot approve or reject; GRNs waiting for me shows it to the checker only', async () => {
      // Admin holds sto.grn.approve but is not the maker here; make Admin the maker of its own GRN instead.
      const own = (await api(admin).post('/stores/grn', grnBody([{ itemId: gear, receivedQty: 1, poLineId: gearLine }]))).body;
      const sub = (await act(admin, '/stores/grn', own, 'submit')).body;
      const self = await act(admin, '/stores/grn', sub, 'approve');
      expect(self.status).toBe(403);
      expect(self.body.code).toBe('MAKER_CHECKER');
      expect((await act(admin, '/stores/grn', sub, 'reject', { reason: 'x' })).body.code).toBe('MAKER_CHECKER');
      const mine = (await api(checker).get('/my-work')).body.groups.find((g: Doc) => g.label === 'Goods receipt notes');
      expect(mine.items.map((i: Doc) => i.number).sort()).toEqual([first.docNo, own.docNo].sort());
      const adminWork = (await api(admin).get('/my-work')).body.groups.find((g: Doc) => g.label === 'Goods receipt notes');
      expect(adminWork?.items.map((i: Doc) => i.number) ?? []).not.toContain(own.docNo);
      expect((await act(checker, '/stores/grn', sub, 'cancel', { reason: 'Entered twice' })).body.status).toBe('CN');
    });

    it('approval posts the goods on QC hold (not usable), updates the PO received quantity and raises grn.posted after the commit', async () => {
      const a = await act(checker, '/stores/grn', first, 'approve');
      expect(a.status).toBe(200);
      expect(a.body.status).toBe('AU');
      expect(await bucket(bolt, 'QC_HOLD')).toBe(60);
      expect(await bucket(bolt, 'FRESH')).toBe(0);
      const row = await t.prisma.stockLedger.findFirstOrThrow({ where: { tenantId: co.id, docId: first.id } });
      expect(row).toMatchObject({ stockType: 'QC_HOLD', docType: 'sto.grn' });
      expect(Number((await t.prisma.purchaseOrderLine.findUniqueOrThrow({ where: { id: boltLine } })).grnQty)).toBe(60);
      expect((await t.prisma.purchaseOrder.findUniqueOrThrow({ where: { id: poId } })).status).toBe('AU');
      expect(events.find((x) => x.e.grnId === first.id)).toMatchObject({ status: 'AU', e: { voucher: 'GRN', vendorId: vendor } });
      first = a.body;
    });

    it('QC hold stock cannot be dispatched or sent out on a gate pass', async () => {
      const ch = await api(admin).post('/dispatch/challans', { challanType: 'SAMPLE', partyId: buyer, docDate: '2026-07-21', lines: [{ itemId: bolt, qty: 1 }] });
      expect(ch.status).toBe(201);
      const sub = (await api(admin).post(`/dispatch/challans/${ch.body.id}/submit`, { rowVersion: ch.body.rowVersion })).body;
      expect((await api(checker).post(`/dispatch/challans/${sub.id}/approve`, { rowVersion: sub.rowVersion })).body.code).toBe('STOCK_NOT_AVAILABLE');
      const gp = (await api(stores).post('/stores/gate-passes', { kind: 'NGP', docDate: '2026-07-21', partyId: jobWorker, godownId: main, lines: [{ itemId: bolt, qty: 1 }] })).body;
      const gs = (await act(stores, '/stores/gate-passes', gp, 'submit')).body;
      expect((await act(checker, '/stores/gate-passes', gs, 'approve')).body.code).toBe('STOCK_NOT_AVAILABLE');
    });

    it('the company tolerance allows that much over the PO line; a fully received PO closes', async () => {
      const tenant = await t.prisma.tenant.findUniqueOrThrow({ where: { id: co.id } });
      await t.prisma.tenant.update({ where: { id: co.id }, data: { settings: { ...(tenant.settings as object), grnOverReceiptPct: 5 } } });
      expect((await api(stores).post('/stores/grn', grnBody([{ itemId: bolt, receivedQty: 46, poLineId: boltLine }]))).body.code).toBe('OVER_RECEIPT');
      await received([{ itemId: bolt, receivedQty: 45, poLineId: boltLine }, { itemId: gear, receivedQty: 10, poLineId: gearLine }]);
      expect((await t.prisma.purchaseOrder.findUniqueOrThrow({ where: { id: poId } })).status).toBe('CL');
      expect((await api(stores).get(`/stores/grn/pending-po?vendorId=${vendor}`)).body.items).toEqual([]);
      expect((await api(stores).post('/stores/grn', grnBody([{ itemId: bolt, receivedQty: 1, poLineId: boltLine }]))).body.code).toBe('PO_NOT_OPEN');
    });

    it('a GRN without a PO needs a reason; a customer is not a supplier', async () => {
      expect((await api(stores).post('/stores/grn', grnBody([{ itemId: gear, receivedQty: 1 }]))).body.code).toBe('NO_PO_REASON_REQUIRED');
      expect((await api(stores).post('/stores/grn', grnBody([{ itemId: gear, receivedQty: 1 }], { vendorId: buyer, noPoReason: 'x' }))).body.code).toBe('PARTY_NOT_VENDOR');
      const d = await api(stores).post('/stores/grn', grnBody([{ itemId: gear, receivedQty: 1 }], { noPoReason: 'Breakdown spare bought at the counter' }));
      expect(d.status).toBe(201);
      expect(d.body.lines[0].rate).toBe('250');
    });

    it('cancel is refused once QC acted on the goods; otherwise it reverses the stock and reopens the PO', async () => {
      await t.prisma.grnLine.updateMany({ where: { docId: first.id }, data: { qcAcceptedQty: 1 } });
      const refused = await act(checker, '/stores/grn', first, 'cancel', { reason: 'Wrong vendor' });
      expect(refused.body.code).toBe('INVALID_STATUS');
      expect(refused.body.message).toMatch(/QC has accepted/);
      await t.prisma.grnLine.updateMany({ where: { docId: first.id }, data: { qcAcceptedQty: 0 } });
      expect((await act(checker, '/stores/grn', first, 'cancel', {})).body.code).toBe('REASON_REQUIRED');
      const c = await act(checker, '/stores/grn', first, 'cancel', { reason: 'Wrong vendor' });
      expect(c.body.status).toBe('CN');
      expect(await bucket(bolt, 'QC_HOLD')).toBe(45);
      expect((await t.prisma.purchaseOrder.findUniqueOrThrow({ where: { id: poId } })).status).toBe('AU');
    });
  });

  describe('views, hidden rates and scope', () => {
    it('GRN and Pending Views: waiting for QC and not yet billed, with export; no rates for a role hiding them', async () => {
      const qc = await api(stores).get('/stores/grn-pending?view=qc');
      expect(qc.status).toBe(200);
      expect(qc.body.items.map((r: Doc) => [r.itemCode, r.pending]).sort()).toEqual([['GR-BOLT', 45], ['GR-GEAR', 10]]);
      expect(qc.body.items[0].rate).toBeDefined();
      expect((await api(stores).get('/stores/grn-pending?view=bill')).body.summary.lines).toBe(2);
      expect((await api(stores).get('/stores/grn-pending?view=po')).body.items.map((r: Doc) => r.pending)).toEqual([55]);
      const hidden = (await api(blind).get('/stores/grn-pending?view=qc')).body.items[0];
      expect(hidden.rate).toBeUndefined();
      expect(hidden.pendingAmount).toBeUndefined();
      const list = (await api(blind).get('/stores/grn')).body.items[0];
      expect(list.totalAmount).toBeUndefined();
      expect((await api(stores).get('/stores/grn-pending/export?view=qc')).status).toBe(200);
    });

    it('branch and year scope; tenant isolation', async () => {
      const id = (await t.prisma.grn.findFirstOrThrow({ where: { tenantId: co.id } })).id;
      expect((await api(admin, 'WK').get(`/stores/grn/${id}`)).status).toBe(404);
      expect((await api(admin, 'HO', '2728').get(`/stores/grn/${id}`)).status).toBe(404);
      expect((await api(wkOnly, 'HO').get('/stores/grn')).status).toBe(403);
      expect((await api(other).get(`/stores/grn/${id}`)).status).toBe(404);
      expect((await api(other).get('/stores/grn')).body.items).toEqual([]);
      expect((await api(other).post('/stores/grn', grnBody([{ itemId: bolt, receivedQty: 1 }], { noPoReason: 'x' }))).status).toBe(404);
    });
  });

  describe('gate pass', () => {
    it('a returnable pass needs a return date and has its own series; goods go out of usable stock only', async () => {
      // 5 gears usable: opening stock posted by the checker.
      const os = (await api(stores).post('/stores/opening-stock', { docDate: '2026-04-01', lines: [{ itemId: gear, godownId: main, qty: 5, rate: 250 }] })).body;
      const oss = (await api(stores).post(`/stores/opening-stock/${os.id}/submit`, { rowVersion: os.rowVersion })).body;
      expect((await api(admin).post(`/stores/opening-stock/${oss.id}/approve`, { rowVersion: oss.rowVersion })).body.status).toBe('AU');

      const noDate = await api(stores).post('/stores/gate-passes', { kind: 'RGP', docDate: '2026-07-22', partyId: jobWorker, godownId: main, lines: [{ itemId: gear, qty: 4 }] });
      expect(noDate.body.code).toBe('RETURN_DATE_REQUIRED');
      const rgp = await api(stores).post('/stores/gate-passes', { kind: 'RGP', docDate: '2026-07-22', expectedReturnDate: '2026-08-05', partyId: jobWorker, godownId: main, purpose: 'Plating', lines: [{ itemId: gear, qty: 4 }] });
      expect(rgp.status).toBe(201);
      expect(rgp.body.docNo).toBe('RGP/2627/00001');
      expect(rgp.body.lines[0]).toMatchObject({ uom: { id: co.uomId } });
      const ngp = await api(stores).post('/stores/gate-passes', { kind: 'NGP', docDate: '2026-07-22', partyId: jobWorker, godownId: main, lines: [{ itemId: gear, qty: 1 }] });
      expect(ngp.body.docNo).toBe('NGP/2627/00002'); // the first NGP was the refused bolt pass above

      const s = (await act(stores, '/stores/gate-passes', rgp.body, 'submit')).body;
      const a = await act(checker, '/stores/gate-passes', s, 'approve');
      expect(a.body.status).toBe('AU');
      expect(await bucket(gear, 'FRESH')).toBe(1);
      const out = await t.prisma.stockLedger.findFirstOrThrow({ where: { tenantId: co.id, docId: rgp.body.id }, include: { voucherType: true } });
      expect(out.voucherType.code).toBe('RGP');

      // Goods back on a return gate pass GRN: on QC hold, returned quantity tracked, the pass closes when all is back.
      const pending = (await api(stores).get(`/stores/grn/pending-gate-pass?partyId=${jobWorker}`)).body.items;
      expect(pending).toMatchObject([{ gatePassNo: 'RGP/2627/00001', pending: 4 }]);
      const gpLine = pending[0].gatePassLineId;
      expect((await api(stores).post('/stores/grn', grnBody([{ itemId: gear, receivedQty: 5, gatePassLineId: gpLine }], { voucher: 'GRG', vendorId: jobWorker }))).body.code).toBe('RETURN_ABOVE_PENDING');
      await received([{ itemId: gear, receivedQty: 3, gatePassLineId: gpLine }], { voucher: 'GRG', vendorId: jobWorker });
      const part = (await api(stores).get(`/stores/gate-passes/${rgp.body.id}`)).body;
      expect(part).toMatchObject({ status: 'AU', pendingReturn: 1 });
      expect((await act(checker, '/stores/gate-passes', part, 'cancel', { reason: 'x' })).body.message).toMatch(/goods have come back/);
      await received([{ itemId: gear, receivedQty: 1, gatePassLineId: gpLine }], { voucher: 'GRG', vendorId: jobWorker });
      expect((await t.prisma.gatePass.findUniqueOrThrow({ where: { id: rgp.body.id } })).status).toBe('CL');
    });

    it('cancelling an authorised non-returnable pass gives the stock back; My work lists passes waiting', async () => {
      const ngp = (await api(stores).post('/stores/gate-passes', { kind: 'NGP', docDate: '2026-07-23', partyId: jobWorker, godownId: main, lines: [{ itemId: gear, qty: 1 }] })).body;
      const s = (await act(stores, '/stores/gate-passes', ngp, 'submit')).body;
      expect((await api(checker).get('/my-work')).body.groups.find((g: Doc) => g.label === 'Gate passes').items.map((i: Doc) => i.number)).toContain(ngp.docNo);
      const a = (await act(checker, '/stores/gate-passes', s, 'approve')).body;
      expect(await bucket(gear, 'FRESH')).toBe(0);
      expect((await act(checker, '/stores/gate-passes', a, 'cancel', { reason: 'Not sent' })).body.status).toBe('CN');
      expect(await bucket(gear, 'FRESH')).toBe(1);
      expect((await api(other).get(`/stores/gate-passes/${ngp.id}`)).status).toBe(404);
    });
  });
});
