import * as ExcelJS from 'exceljs';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 3a-2: the godown on each challan and invoice line (default the branch's main godown, the godown stock check,
 * older lines without a godown), order blocks restored when a dispatch is cancelled, the Stock Journal (approval
 * rules, numbering, posting by the AD voucher type's effect) and the Item Ledger drill-down, with hidden rates,
 * stale rowVersion and tenant isolation. Sample data only.
 */
describe('Godown dispatch, stock journal and item ledger (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let stores: string;
  let approver: string;
  let control: string;
  let accounts: string;
  let releaser: string;
  let billing: string;
  let blind: string;
  let party: string;
  let pump: string;
  let valve: string;
  let mainG: string; // A-MAIN
  let side: string; // B-SIDE, made the branch's main godown
  let s1: string; // location in B-SIDE
  let rej: string; // rejected-stock location in A-MAIN
  let farG: string; // a godown of another branch

  const H = (token: string) => ({ ...bearer(token), 'X-Branch': 'HO', 'X-FY': '2627' });
  const api = (token: string) => ({
    get: (p: string) => t.http().get(`/api/v1${p}`).set(H(token)),
    post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H(token)).send(b),
    put: (p: string, b: object) => t.http().put(`/api/v1${p}`).set(H(token)).send(b),
  });
  type Doc = { id: string; rowVersion: number; [k: string]: any };
  const usableIn = async (itemId: string, godownId: string) =>
    (await api(admin).get(`/stores/stock-statement?itemId=${itemId}&godownId=${godownId}&usableOnly=true`)).body.summary.usableQty;
  const setNegative = async (on: boolean) => {
    const s = (await api(admin).get('/settings')).body;
    expect((await api(admin).put('/settings', { rowVersion: s.rowVersion, allowNegativeStock: on })).status).toBe(200);
  };
  /** A sample challan (no order), submitted. */
  const challan = async (lines: object[]): Promise<Doc> => {
    const d = await api(admin).post('/dispatch/challans', { challanType: 'SAMPLE', partyId: party, docDate: '2026-07-10', lines });
    expect(d.status).toBe(201);
    return (await api(admin).post(`/dispatch/challans/${d.body.id}/submit`, { rowVersion: d.body.rowVersion })).body;
  };
  const approveChallan = (d: Doc) => api(approver).post(`/dispatch/challans/${d.id}/approve`, { rowVersion: d.rowVersion });

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Godown Co');
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    stores = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.stores], 'stores'))).accessToken;
    const head = await makeRole(t.prisma, co.id, [
      'sto.opening_stock.view', 'sto.opening_stock.approve', 'sto.stock_journal.view', 'sto.stock_journal.approve', 'sto.stock_journal.cancel',
      'ord.order.view', 'ord.order.approve', 'dis.challan.view', 'dis.challan.approve', 'dis.invoice.view', 'dis.invoice.approve',
    ], { name: 'Approver' });
    approver = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [head], 'approver'))).accessToken;
    control = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.order_control], 'control'))).accessToken;
    accounts = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.accounts], 'accounts'))).accessToken;
    billing = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.billing], 'billing'))).accessToken;
    const rel = await makeRole(t.prisma, co.id, ['ord.order.view', 'ord.invoice_clearance.view', 'ord.invoice_clearance.approve'], { name: 'Clearance release' });
    releaser = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [rel], 'releaser'))).accessToken;
    const hidden = await makeRole(t.prisma, co.id, ['sto.stock.view', 'sto.stock.export', 'sto.stock_journal.view'], { name: 'No cost', hidden: ['purchase_rate'] });
    blind = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [hidden], 'blind'))).accessToken;

    const gujarat = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '24' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId: gujarat, gstin: '24AAACS1234F1Z5' } });
    party = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-GDN', name: 'Sample Godown Buyer', type: 'CUSTOMER', stateId: gujarat } })).id;
    const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
    const hsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '84137010', description: 'Sample pumps', taxId: tax18.id } });
    await t.prisma.hsnRate.create({ data: { tenantId: co.id, hsnId: hsn.id, taxId: tax18.id, effectiveFrom: new Date('2025-01-01') } });
    pump = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'GD-PUMP', name: 'Sample Pump', uomId: co.uomId, hsnId: hsn.id, salesRate: 1000, purchaseRate: 600 } })).id;
    valve = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'GD-VALVE', name: 'Sample Valve', uomId: co.uomId, hsnId: hsn.id, salesRate: 250, purchaseRate: 100 } })).id;

    mainG = (await api(admin).post('/masters/godowns', { branchId: co.branchId, code: 'A-MAIN', name: 'Sample Main Store' })).body.id;
    side = (await api(admin).post('/masters/godowns', { branchId: co.branchId, code: 'B-SIDE', name: 'Sample Side Store' })).body.id;
    const types = (await api(admin).get('/masters/location-types')).body.items as Doc[];
    const type = (c: string) => types.find((x) => x.code === c)!.id;
    s1 = (await api(admin).post('/masters/locations', { godownId: side, locationTypeId: type('RACK'), code: 'S1', name: 'Side rack 1' })).body.id;
    rej = (await api(admin).post('/masters/locations', { godownId: mainG, locationTypeId: type('OPEN'), code: 'REJ', name: 'Rejected area', isRejected: true })).body.id;
    const far = await t.prisma.branch.create({ data: { tenantId: co.id, code: 'FAR', name: 'Sample Far Branch' } });
    farG = (await t.prisma.godown.create({ data: { tenantId: co.id, branchId: far.id, code: 'FAR-G', name: 'Sample Far Store' } })).id;

    // Opening stock: pump 5 in A-MAIN, 3 in B-SIDE/S1, 2 in the rejected area (not usable).
    const os = await api(stores).post('/stores/opening-stock', {
      docDate: '2026-04-01',
      lines: [{ itemId: pump, godownId: mainG, qty: 5, rate: 100 }, { itemId: pump, godownId: side, locationId: s1, qty: 3, rate: 100 }, { itemId: pump, godownId: mainG, locationId: rej, qty: 2, rate: 100 }],
    });
    const sb = (await api(stores).post(`/stores/opening-stock/${os.body.id}/submit`, { rowVersion: os.body.rowVersion })).body;
    expect((await api(approver).post(`/stores/opening-stock/${sb.id}/approve`, { rowVersion: sb.rowVersion })).body.status).toBe('AU');
  });
  afterAll(() => t.close());

  describe('godown on dispatch lines', () => {
    it('the branch main godown is a godown of the branch; the lookup offers it with usable stock', async () => {
      const b = (await api(admin).get(`/branches/${co.branchId}`)).body;
      const body = { code: b.code, name: b.name, gstin: b.gstin, stateId: b.stateId, rowVersion: b.rowVersion };
      expect((await api(admin).put(`/branches/${co.branchId}`, { ...body, godownDefaultId: farG })).body.code).toBe('GODOWN_NOT_IN_BRANCH');
      const ok = await api(admin).put(`/branches/${co.branchId}`, { ...body, godownDefaultId: side });
      expect(ok.status).toBe(200);
      expect(ok.body.godownDefault).toMatchObject({ code: 'B-SIDE' });
      const look = (await api(billing).get(`/dispatch/challans/godowns?itemIds=${pump}`)).body;
      expect(look.mainGodownId).toBe(side);
      expect(look.godowns.map((g: Doc) => g.code)).toEqual(['A-MAIN', 'B-SIDE']);
      // Rejected-stock locations are not offered, and their stock is not usable.
      expect(look.godowns[0].locations).toEqual([]);
      expect(look.stock).toEqual(expect.arrayContaining([{ itemId: pump, godownId: mainG, locationId: null, qty: 5 }, { itemId: pump, godownId: side, locationId: s1, qty: 3 }]));
      expect(look.stock).toHaveLength(2);
    });

    it('a line without a godown takes the main godown; a godown of the branch and a usable location of it are required', async () => {
      const d = await api(admin).post('/dispatch/challans', { challanType: 'SAMPLE', partyId: party, docDate: '2026-07-10', lines: [{ itemId: pump, qty: 1 }] });
      expect(d.status).toBe(201);
      expect(d.body.lines[0]).toMatchObject({ godownId: side, locationId: null, godown: expect.objectContaining({ code: 'B-SIDE' }) });
      const bad = (lines: object[]) => api(admin).post('/dispatch/challans', { challanType: 'SAMPLE', partyId: party, docDate: '2026-07-10', lines });
      expect((await bad([{ itemId: pump, qty: 1, godownId: farG }])).body.code).toBe('GODOWN_NOT_IN_BRANCH');
      expect((await bad([{ itemId: pump, qty: 1, godownId: side, locationId: rej }])).body.code).toBe('LOCATION_NOT_IN_GODOWN');
      expect((await bad([{ itemId: pump, qty: 1, godownId: mainG, locationId: rej }])).body.code).toBe('LOCATION_REJECTED');
      await api(admin).post(`/dispatch/challans/${d.body.id}/cancel`, { rowVersion: d.body.rowVersion, reason: 'Test draft' });
    });

    it('the godown stock check: refused beyond the usable stock in the chosen godown or location', async () => {
      // 8 usable in the branch, but only 5 in A-MAIN.
      const six = await challan([{ itemId: pump, qty: 6, godownId: mainG }]);
      expect((await approveChallan(six)).body.code).toBe('STOCK_NOT_AVAILABLE_IN_GODOWN');
      const four = await challan([{ itemId: pump, qty: 4, godownId: side, locationId: s1 }]);
      expect((await approveChallan(four)).body.code).toBe('STOCK_NOT_AVAILABLE_IN_GODOWN');
      // Two lines of the same godown count together (3 + 3 > 5).
      const two = await challan([{ itemId: pump, qty: 3, godownId: mainG }, { itemId: pump, qty: 3, godownId: mainG }]);
      expect((await approveChallan(two)).body.code).toBe('STOCK_NOT_AVAILABLE_IN_GODOWN');
      for (const d of [six, four, two]) await api(admin).post(`/dispatch/challans/${d.id}/cancel`, { rowVersion: d.rowVersion, reason: 'Too much' });

      const ok = await challan([{ itemId: pump, qty: 4, godownId: mainG }, { itemId: pump, qty: 2, godownId: side, locationId: s1 }]);
      const issued = await approveChallan(ok);
      expect(issued.body.status).toBe('AU');
      const rows = await t.prisma.stockLedger.findMany({ where: { tenantId: co.id, docId: ok.id }, orderBy: { seq: 'asc' } });
      expect(rows.map((r) => [r.godownId, r.locationId, Number(r.qtyOut)])).toEqual([[mainG, null, 4], [side, s1, 2]]);
      expect(await usableIn(pump, mainG)).toBe(1);
      expect(await usableIn(pump, side)).toBe(1);
      const back = await api(admin).post(`/dispatch/challans/${ok.id}/cancel`, { rowVersion: issued.body.rowVersion, reason: 'Returned' });
      expect(back.body.status).toBe('CN');
      expect(await usableIn(pump, mainG)).toBe(5);
    });

    it('with negative stock allowed the rest goes out of the chosen godown', async () => {
      await setNegative(true);
      const d = await challan([{ itemId: pump, qty: 7, godownId: mainG }]);
      expect((await approveChallan(d)).body.status).toBe('AU');
      expect(await usableIn(pump, mainG)).toBe(-2);
      expect(await usableIn(pump, side)).toBe(3);
      const now = await t.prisma.challan.findUniqueOrThrow({ where: { id: d.id } });
      await api(admin).post(`/dispatch/challans/${d.id}/cancel`, { rowVersion: now.rowVersion, reason: 'Undo' });
      await setNegative(false);
      expect(await usableIn(pump, mainG)).toBe(5);
    });

    it('an older line without a godown still issues, taking stock as before', async () => {
      const d = await challan([{ itemId: pump, qty: 1 }]);
      await t.prisma.challanLine.updateMany({ where: { docId: d.id }, data: { godownId: null } }); // as saved before 3a-2
      expect((await approveChallan(d)).body.status).toBe('AU');
      const row = await t.prisma.stockLedger.findFirstOrThrow({ where: { tenantId: co.id, docId: d.id } });
      expect(row.godownId).toBe(mainG); // the branch's godowns by code, as in 3a
      const now = await t.prisma.challan.findUniqueOrThrow({ where: { id: d.id } });
      await api(admin).post(`/dispatch/challans/${d.id}/cancel`, { rowVersion: now.rowVersion, reason: 'Undo' });
    });
  });

  describe('cancelled dispatch restores the order blocks', () => {
    /** An order for pumps, blocked in full, cleared, paid and released by Invoice Clearance. */
    const blockedOrder = async (qty: number) => {
      const o = await api(admin).post('/orders', {
        docDate: '2026-07-01', deliveryDate: '2026-09-15', partyId: party, poNo: 'PO-GDN', poDate: '2026-06-28', orderType: 'PR_STD', lines: [{ itemId: pump, qty, listRate: 1000 }],
      });
      expect(o.status).toBe(201);
      const a = (await api(approver).post(`/orders/${o.body.id}/approve`, { rowVersion: o.body.rowVersion })).body;
      const b = await api(control).post(`/orders/${a.id}/stock-blocks`, { rowVersion: a.rowVersion, lines: [{ lineId: a.lines[0].id, qty }] });
      expect(b.status).toBe(200);
      const c = await api(control).post(`/orders/${a.id}/clear`, { rowVersion: b.body.rowVersion, paymentTermsConfirmed: true, advanceReceived: 0, confirmedAmount: Number(a.grandTotal) });
      expect(c.status).toBe(200);
      const ord = await t.prisma.order.findUniqueOrThrow({ where: { id: a.id } });
      expect((await api(accounts).put(`/orders/${ord.id}/payment-status`, { rowVersion: ord.rowVersion, paymentStatus: 'RECEIVED' })).status).toBe(200);
      const r = await t.prisma.invoiceClearance.findUniqueOrThrow({ where: { orderId: ord.id } });
      expect((await api(releaser).post(`/orders/invoice-clearance/${r.id}/release`, { rowVersion: r.rowVersion })).status).toBe(200);
      return t.prisma.order.findUniqueOrThrow({ where: { id: ord.id }, include: { lines: true } });
    };
    const active = (orderId: string) => t.prisma.stockBlock.findMany({ where: { tenantId: co.id, orderId, status: 'ACTIVE' } });

    it('a challan uses the blocks up; cancelling it reverses the stock and blocks it again', async () => {
      const order = await blockedOrder(2);
      expect((await active(order.id)).map((b) => Number(b.qty))).toEqual([2]);
      const d = await api(billing).post(`/dispatch/challans/from-order/${order.id}`);
      expect(d.status).toBe(201);
      expect(d.body.lines[0].godownId).toBe(side); // the main godown
      const sb = (await api(billing).post(`/dispatch/challans/${d.body.id}/submit`, { rowVersion: d.body.rowVersion })).body;
      const issued = (await approveChallan(sb)).body;
      expect(issued.status).toBe('AU');
      expect(await active(order.id)).toEqual([]);
      const used = await t.prisma.stockBlock.findMany({ where: { tenantId: co.id, usedDocId: d.body.id } });
      expect(used.map((b) => [b.usedDocType, Number(b.usedQty)])).toEqual([['dis.challan', 2]]);

      const cancelled = await api(admin).post(`/dispatch/challans/${d.body.id}/cancel`, { rowVersion: issued.rowVersion, reason: 'Truck did not leave' });
      expect(cancelled.body.status).toBe('CN');
      expect((await active(order.id)).map((b) => Number(b.qty))).toEqual([2]);
      expect(await usableIn(pump, side)).toBe(3);
      expect((await t.prisma.stockBlock.findUniqueOrThrow({ where: { id: used[0].id } })).restoredAt).not.toBeNull();
      const audit = await t.prisma.auditLog.findMany({ where: { tenantId: co.id, entity: 'ord.stock_block', action: 'RESTORE' } });
      expect(audit).toHaveLength(1);
    });

    it('an invoice without a challan does the same (part of the order, so it may be cancelled)', async () => {
      const order = await blockedOrder(2);
      const inv = await api(billing).post('/dispatch/invoices', { orderId: order.id, invoiceType: 'GST_TAX', docDate: '2026-07-20', lines: [{ orderLineId: order.lines[0].id, qty: 1, godownId: mainG }] });
      expect(inv.status).toBe(201);
      expect(inv.body.lines[0]).toMatchObject({ godownId: mainG, godown: expect.objectContaining({ code: 'A-MAIN' }) });
      const sb = (await api(billing).post(`/dispatch/invoices/${inv.body.id}/submit`, { rowVersion: inv.body.rowVersion })).body;
      const issued = (await api(approver).post(`/dispatch/invoices/${sb.id}/approve`, { rowVersion: sb.rowVersion })).body;
      expect(issued.status).toBe('AU');
      expect((await active(order.id)).map((b) => Number(b.qty))).toEqual([1]); // the rest stays blocked
      const out = await t.prisma.stockLedger.findFirstOrThrow({ where: { tenantId: co.id, docId: inv.body.id } });
      expect(out.godownId).toBe(mainG);
      const cancelled = await api(admin).post(`/dispatch/invoices/${inv.body.id}/cancel`, { rowVersion: issued.rowVersion, reason: 'Wrong buyer' });
      expect(cancelled.body.status).toBe('CN');
      expect((await active(order.id)).map((b) => Number(b.qty))).toEqual([1, 1]);
    });
  });

  describe('stock journal', () => {
    const act = (token: string, d: Doc, action: string, body: Record<string, unknown> = {}) => api(token).post(`/stores/stock-journal/${d.id}/${action}`, { rowVersion: d.rowVersion, ...body });
    let posted: Doc;

    it('the maker cannot reject their own journal (same rule as approve); they may still cancel it', async () => {
      const d = await api(admin).post('/stores/stock-journal', { docDate: '2026-07-15', adjustReason: 'Sample: own count', lines: [{ itemId: valve, godownId: side, locationId: s1, direction: 1, qty: 1, rate: 50 }] });
      expect(d.status).toBe(201);
      const sb = (await act(admin, d.body, 'submit')).body;
      // Maker-checker on reject: the same rule as approve, audited outside the transaction.
      const rj = await act(admin, sb, 'reject', { reason: 'Sample: own journal' });
      expect(rj.status).toBe(403);
      expect(rj.body).toMatchObject({ code: 'MAKER_CHECKER', message: 'You entered this document, so another user must reject it' });
      expect(await t.prisma.auditLog.count({ where: { entityId: sb.id, action: 'REJECT_REFUSED' } })).toBe(1);
      expect((await act(admin, sb, 'cancel', { reason: 'Sample: entered in error' })).body.status).toBe('CN');
    });

    it('needs a reason; stale rowVersion; maker-checker; numbered and posted by the AD voucher type on the last approval', async () => {
      const body = {
        docDate: '2026-07-15', adjustReason: 'Physical count difference',
        lines: [{ itemId: valve, godownId: side, locationId: s1, direction: 1, qty: 10, rate: 50 }, { itemId: pump, godownId: mainG, direction: -1, qty: 1 }],
      };
      expect((await api(stores).post('/stores/stock-journal', { ...body, adjustReason: '  ' })).body.code).toBe('ADJUST_REASON_REQUIRED');
      expect((await api(stores).post('/stores/stock-journal', { ...body, lines: [{ ...body.lines[0], direction: 2 }] })).status).toBe(400);
      const d = await api(stores).post('/stores/stock-journal', body);
      expect(d.status).toBe(201);
      // The decrease is valued at the current cost (100); the total is the value moved either way.
      expect(d.body).toMatchObject({ status: 'DR', docNo: null, totalIn: '10', totalOut: '1', totalValue: '600' });
      const edited = await api(stores).put(`/stores/stock-journal/${d.body.id}`, { ...body, remarks: 'Counted by two people', rowVersion: d.body.rowVersion });
      expect(edited.status).toBe(200);
      expect((await api(stores).put(`/stores/stock-journal/${d.body.id}`, { ...body, rowVersion: d.body.rowVersion })).status).toBe(409);
      const sb = (await act(stores, edited.body, 'submit')).body;
      expect(sb.status).toBe('SB');
      expect((await act(stores, sb, 'approve')).status).toBe(403);

      // Approval Rules: two steps; the approver role's limit (500) is below this journal's value, so step 2 follows.
      const step1 = (await t.prisma.role.findFirstOrThrow({ where: { tenantId: co.id, name: 'Approver' } })).id;
      await t.prisma.rolePermission.updateMany({ where: { roleId: step1, permission: 'sto.stock_journal.approve' }, data: { approvalLimit: 500 } });
      expect((await api(admin).post('/workflow/approval-rules', { docType: 'sto.stock_journal', step: 1, minAmount: 0, roleId: step1 })).status).toBe(201);
      expect((await api(admin).post('/workflow/approval-rules', { docType: 'sto.stock_journal', step: 2, minAmount: 500, roleId: co.adminRoleId })).status).toBe(201);
      const sb2 = (await act(stores, (await act(admin, sb, 'reject', { reason: 'Resubmit under the rules' })).body, 'submit')).body;
      const first = await act(approver, sb2, 'approve');
      expect(first.body).toMatchObject({ status: 'SB', approvalStep: 2, docNo: null });
      expect(await t.prisma.stockLedger.count({ where: { tenantId: co.id, docId: d.body.id } })).toBe(0);
      posted = (await act(admin, first.body, 'approve')).body;
      expect(posted.status).toBe('AU');
      expect(posted.docNo).toBe(`${co.code}/HO/AD/00001/2627`);
      const rows = await t.prisma.stockLedger.findMany({ where: { tenantId: co.id, docId: d.body.id }, include: { voucherType: true }, orderBy: { seq: 'asc' } });
      expect(rows.map((r) => [r.voucherType.code, r.itemId, Number(r.qtyIn), Number(r.qtyOut), Number(r.rate)])).toEqual([['AD', valve, 10, 0, 50], ['AD', pump, 0, 1, 100]]);
      expect(await usableIn(pump, mainG)).toBe(4);
      const audit = await t.prisma.auditLog.findMany({ where: { tenantId: co.id, entityId: d.body.id }, select: { action: true } });
      expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['CREATE', 'UPDATE', 'SUBMIT', 'NEXT_STEP', 'POST']));
      await t.prisma.approvalRule.deleteMany({ where: { tenantId: co.id, docType: 'sto.stock_journal' } });
      await t.prisma.rolePermission.updateMany({ where: { roleId: step1, permission: 'sto.stock_journal.approve' }, data: { approvalLimit: null } });
    });

    it('a decrease beyond the stock in its godown and stock type is refused unless negative stock is allowed', async () => {
      const d = await api(stores).post('/stores/stock-journal', { docDate: '2026-07-16', adjustReason: 'Damaged in store', lines: [{ itemId: pump, godownId: side, locationId: s1, direction: -1, qty: 4 }] });
      const sb = (await act(stores, d.body, 'submit')).body;
      expect((await act(approver, sb, 'approve')).body.code).toBe('STOCK_NOT_AVAILABLE_IN_GODOWN');
      expect(await t.prisma.stockJournal.findUniqueOrThrow({ where: { id: d.body.id } })).toMatchObject({ status: 'SB', docNo: null });
      // Rejected stock can be written off: it is a bucket of its own.
      const w = await api(stores).post('/stores/stock-journal', { docDate: '2026-07-16', adjustReason: 'Scrapped', lines: [{ itemId: pump, godownId: mainG, locationId: rej, direction: -1, qty: 2 }] });
      const wsb = (await act(stores, w.body, 'submit')).body;
      expect((await act(approver, wsb, 'approve')).body.status).toBe('AU');
      await act(stores, sb, 'cancel', { reason: 'Recounted' });
    });

    it('cancelling a posted journal reverses it; stock it added cannot be taken back once used', async () => {
      const used = await challan([{ itemId: valve, qty: 8, godownId: side, locationId: s1 }]);
      const issued = (await approveChallan(used)).body;
      expect(issued.status).toBe('AU');
      expect((await act(approver, posted, 'cancel', { reason: 'Wrong count' })).body.code).toBe('STOCK_IN_USE');
      await api(admin).post(`/dispatch/challans/${used.id}/cancel`, { rowVersion: issued.rowVersion, reason: 'Undo' });
      const c = await act(approver, posted, 'cancel', { reason: 'Wrong count' });
      expect(c.body.status).toBe('CN');
      expect(await usableIn(valve, side)).toBe(0);
      expect(await usableIn(pump, mainG)).toBe(5);
      expect(await t.prisma.stockLedger.count({ where: { tenantId: co.id, docId: posted.id, reversesId: { not: null } } })).toBe(2);
    });

    it('a role that hides the purchase rate sees no rate or value', async () => {
      const doc = (await api(blind).get(`/stores/stock-journal/${posted.id}`)).body;
      expect(doc).not.toHaveProperty('totalValue');
      expect(doc.lines[0]).not.toHaveProperty('rate');
      expect(doc.lines[0]).not.toHaveProperty('value');
      expect((await api(blind).get('/stores/stock-journal')).body.items[0]).not.toHaveProperty('totalValue');
    });
  });

  describe('item ledger', () => {
    it('rows with in, out and running balance, filters and the opening balance before the from date', async () => {
      const all = (await api(stores).get(`/stores/item-ledger?itemId=${pump}&pageSize=100`)).body;
      expect(all.summary.item).toMatchObject({ code: 'GD-PUMP' });
      expect(all.summary.opening).toBe(0);
      const last = all.items[all.items.length - 1];
      expect(last.balance).toBe(all.summary.closing);
      const statement = (await api(stores).get(`/stores/stock-statement?itemId=${pump}`)).body.summary.totalQty;
      expect(all.summary.closing).toBe(statement);
      expect(all.items[0]).toMatchObject({ txnDate: '2026-04-01', voucherCode: 'OS', qtyIn: 5, qtyOut: 0, balance: 5, stockTypeLabel: 'Fresh' });
      expect(all.items.some((r: Doc) => r.reversal && r.voucherCode === 'DC')).toBe(true);
      expect(all.items[0]).toHaveProperty('rate');

      const side1 = (await api(stores).get(`/stores/item-ledger?itemId=${pump}&godownId=${side}&locationId=${s1}`)).body;
      expect(side1.items.every((r: Doc) => r.godownCode === 'B-SIDE' && r.locationCode === 'S1')).toBe(true);
      const later = (await api(stores).get(`/stores/item-ledger?itemId=${pump}&from=2026-07-01`)).body;
      expect(later.summary.opening).toBe(10); // the opening stock of April
      expect(later.items[0].balance).toBe(10 + later.items[0].qtyIn - later.items[0].qtyOut);
      const ad = (await api(admin).get('/masters/voucher-types?q=AD')).body.items.find((v: Doc) => v.code === 'AD');
      const onlyAd = (await api(stores).get(`/stores/item-ledger?itemId=${pump}&voucherTypeId=${ad.id}`)).body;
      expect(onlyAd.items.every((r: Doc) => r.voucherCode === 'AD')).toBe(true);
      expect((await api(stores).get('/stores/item-ledger')).status).toBe(400); // the item is required
    });

    it('hidden rate: no rate or value in rows or export', async () => {
      const r = (await api(blind).get(`/stores/item-ledger?itemId=${pump}`)).body;
      expect(r.items[0]).not.toHaveProperty('rate');
      expect(r.items[0]).not.toHaveProperty('value');
      const xls = await api(blind).get(`/stores/item-ledger/export?itemId=${pump}`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (x: Buffer) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); });
      expect(xls.status).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(xls.body);
      const header = (wb.worksheets[0].getRow(1).values as string[]).filter(Boolean);
      expect(header).toEqual(expect.arrayContaining(['Date', 'Voucher', 'In', 'Out', 'Balance', 'Godown', 'Location']));
      expect(header).not.toContain('Rate');
      expect(header).not.toContain('Value');
    });
  });

  describe('isolation', () => {
    it('another company sees and changes nothing', async () => {
      const other = await makeTenant(t.prisma, 'Other Godown Co');
      const o = (await signIn(t, other.code, other.admin)).accessToken;
      const j = await t.prisma.stockJournal.findFirstOrThrow({ where: { tenantId: co.id } });
      expect((await api(o).get(`/stores/stock-journal/${j.id}`)).status).toBe(404);
      expect((await api(o).post(`/stores/stock-journal/${j.id}/cancel`, { rowVersion: j.rowVersion, reason: 'x' })).status).toBe(404);
      expect((await api(o).get('/stores/stock-journal')).body.items).toEqual([]);
      expect((await api(o).get(`/stores/item-ledger?itemId=${pump}`)).status).toBe(404);
      expect((await api(o).post('/stores/stock-journal', { docDate: '2026-07-15', adjustReason: 'x', lines: [{ itemId: pump, godownId: mainG, direction: 1, qty: 1 }] })).status).toBe(404);
      const look = (await api(o).get('/dispatch/challans/godowns')).body;
      expect(look.godowns.map((g: Doc) => g.id)).not.toContain(mainG);
      expect((await api(o).get(`/dispatch/challans/godowns?itemIds=${pump}`)).body.stock).toEqual([]);
    });
  });
});
