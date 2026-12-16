import { EventEmitter2 } from '@nestjs/event-emitter';
import { allowDispatchWithoutStock, bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 2 slice 2d-1: Invoice Clearance (gate 2) and Invoice Entry. The hard stop (advance and credit clients, payment
 * status set by an authorised user), the override with a reason in sys_override_log and the Audit view, invoice.cleared;
 * invoices with GST by the invoice date, round-off, numbering per GSTIN on issue (two branches on one GSTIN share a
 * series, another GSTIN has its own), maker-checker, statuses with reasons, order A to PE to E, invoice.issued. Tenant
 * isolation, branch and Sales scope and stale rowVersion. Sample data only.
 */
describe('Invoice Clearance and Invoice Entry (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let admin2: string;
  let approver: string;
  let control: string;
  let releaser: string;
  let accounts: string;
  let billing: string;
  let local: string; // customer in the branch's state
  let away: string; // customer in another state
  let pump: string;
  let valve: string;

  const H = (token: string, branch = 'HO') => ({ ...bearer(token), 'X-Branch': branch, 'X-FY': '2627' });
  const api = (token: string, branch?: string) => ({
    get: (p: string) => t.http().get(`/api/v1${p}`).set(H(token, branch)),
    post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H(token, branch)).send(b),
    put: (p: string, b: object) => t.http().put(`/api/v1${p}`).set(H(token, branch)).send(b),
  });
  type Doc = { id: string; rowVersion: number; [k: string]: any };

  /** An order authorised and cleared at gate 1, so order.confirmed opened its Invoice Clearance request. */
  const confirmed = async (over: Record<string, unknown> = {}, branch = 'HO'): Promise<Doc> => {
    const o = await api(admin, branch).post('/orders', {
      docDate: '2026-07-01', deliveryDate: '2026-09-15', partyId: local, poNo: 'PO-INV-1', poDate: '2026-06-28', orderType: 'PR_STD',
      lines: [{ itemId: pump, qty: 2, listRate: 1000.3 }, { itemId: valve, qty: 4, listRate: 250 }], ...over,
    });
    expect(o.status).toBe(201);
    const a = (await api(approver, branch).post(`/orders/${o.body.id}/approve`, { rowVersion: o.body.rowVersion })).body;
    const c = await api(control, branch).post(`/orders/${a.id}/clear`, { rowVersion: a.rowVersion, paymentTermsConfirmed: true, advanceReceived: 0, confirmedAmount: Number(a.grandTotal) });
    expect(c.status).toBe(200);
    return c.body;
  };
  const requestOf = (orderId: string) => t.prisma.invoiceClearance.findUniqueOrThrow({ where: { orderId } });
  const pay = async (order: Doc, paymentStatus: string, branch = 'HO') => {
    const o = await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    const r = await api(accounts, branch).put(`/orders/${order.id}/payment-status`, { rowVersion: o.rowVersion, paymentStatus });
    expect(r.status).toBe(200);
  };
  /** Payment received and released for invoicing. */
  const released = async (over: Record<string, unknown> = {}, branch = 'HO') => {
    const o = await confirmed(over, branch);
    await pay(o, 'RECEIVED', branch);
    const r = await requestOf(o.id);
    const res = await api(releaser, branch).post(`/orders/invoice-clearance/${r.id}/release`, { rowVersion: r.rowVersion });
    expect(res.status).toBe(200);
    return t.prisma.order.findUniqueOrThrow({ where: { id: o.id }, include: { lines: { orderBy: { seq: 'asc' } } } });
  };
  const invoiceBody = (order: { id: string; lines: { id: string; qty: unknown }[] }, over: Record<string, unknown> = {}) => ({
    orderId: order.id, invoiceType: 'GST_TAX', docDate: '2026-07-20', transporterName: 'Sample Roadways', vehicleNo: 'GJ01AB1234', lrNo: 'LR-1',
    lines: order.lines.map((l) => ({ orderLineId: l.id, qty: Number(l.qty) })), ...over,
  });
  const act = (token: string, d: Doc, action: string, body: Record<string, unknown> = {}, branch?: string) => api(token, branch).post(`/dispatch/invoices/${d.id}/${action}`, { rowVersion: d.rowVersion, ...body });
  /** Draft, submitted by billing and issued by the approver. */
  const issue = async (body: object, branch?: string): Promise<Doc> => {
    const d = await api(billing, branch).post('/dispatch/invoices', body);
    expect(d.status).toBe(201);
    const s = (await act(billing, d.body, 'submit', {}, branch)).body;
    const a = await act(approver, s, 'approve', {}, branch);
    expect(a.body.status).toBe('AU');
    return a.body;
  };

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Invoice Co');
    const gujarat = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '24' } })).id;
    const maharashtra = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '27' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId: gujarat, gstin: '24AAACS1234F1Z5' } });
    // WK shares the HO GSTIN (one series); PN has its own registration in another state.
    const wk = await t.prisma.branch.create({ data: { tenantId: co.id, code: 'WK', name: 'Sample Works', stateId: gujarat, gstin: '24AAACS1234F1Z5' } });
    const pn = await t.prisma.branch.create({ data: { tenantId: co.id, code: 'PN', name: 'Sample Pune', stateId: maharashtra, gstin: '27AAACS1234F1Z9' } });
    for (const b of [wk, pn]) await t.prisma.userBranch.create({ data: { tenantId: co.id, userId: co.admin.id, branchId: b.id } });
    await allowDispatchWithoutStock(t.prisma, co.id);
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    admin2 = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.adminRoleId], 'admintwo'))).accessToken;

    local = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-LOC', name: 'Sample Local Buyer', type: 'CUSTOMER', stateId: gujarat } })).id;
    away = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-AWAY', name: 'Sample Distant Buyer', type: 'CUSTOMER', stateId: maharashtra } })).id;
    const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
    const tax28 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 28 } });
    const hsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '84137010', description: 'Sample pumps', taxId: tax18.id } });
    await t.prisma.hsnRate.create({ data: { tenantId: co.id, hsnId: hsn.id, taxId: tax18.id, effectiveFrom: new Date('2025-01-01') } });
    // The rate changes on 1 October: invoices dated after it use 28 %.
    await t.prisma.hsnRate.create({ data: { tenantId: co.id, hsnId: hsn.id, taxId: tax28.id, effectiveFrom: new Date('2026-10-01') } });
    pump = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'INV-PUMP', name: 'Sample Pump', uomId: co.uomId, hsnId: hsn.id, salesRate: 1000, purchaseRate: 600 } })).id;
    valve = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'INV-VALVE', name: 'Sample Valve', uomId: co.uomId, hsnId: hsn.id, salesRate: 250, purchaseRate: 100 } })).id;

    const head = await makeRole(t.prisma, co.id, ['ord.order.view', 'ord.order.approve', 'dis.invoice.view', 'dis.invoice.approve'], { name: 'Approver' });
    approver = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [head], 'approver'))).accessToken;
    control = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.order_control], 'control'))).accessToken;
    const rel = await makeRole(t.prisma, co.id, ['ord.order.view', 'ord.invoice_clearance.view', 'ord.invoice_clearance.approve'], { name: 'Clearance release' });
    releaser = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [rel], 'releaser'))).accessToken;
    accounts = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.accounts], 'accounts'))).accessToken;
    billing = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.billing], 'billing'))).accessToken;
  });
  afterAll(() => t.close());
  afterEach(() => jest.restoreAllMocks());

  describe('Invoice Clearance (gate 2)', () => {
    it('order.confirmed opens a request; the worklist shows why it is stopped', async () => {
      const o = await confirmed();
      const r = await requestOf(o.id);
      expect(r).toMatchObject({ status: 'PENDING', override: false });
      const list = await api(control).get('/orders/invoice-clearance');
      expect(list.status).toBe(200);
      const row = list.body.items.find((x: Doc) => x.orderId === o.id);
      expect(row).toMatchObject({ basis: 'ADVANCE', stop: { code: 'PAYMENT_NOT_RECEIVED' }, order: { docNo: o.docNo } });
    });

    it('is a hard stop: no release and no invoice until the payment is received', async () => {
      const o = await confirmed();
      const r = await requestOf(o.id);
      const refused = await api(releaser).post(`/orders/invoice-clearance/${r.id}/release`, { rowVersion: r.rowVersion });
      expect(refused.body.code).toBe('PAYMENT_NOT_RECEIVED');
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: r.id, action: 'RELEASE_REFUSED' } })).toBe(1);
      const order = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id }, include: { lines: true } });
      expect((await api(billing).post('/dispatch/invoices', invoiceBody(order))).body.code).toBe('INVOICE_NOT_CLEARED');
      // Only a user with ord.payment_status.edit sets the payment status; it is audited.
      expect((await api(billing).put(`/orders/${o.id}/payment-status`, { rowVersion: order.rowVersion, paymentStatus: 'RECEIVED' })).status).toBe(403);
      await pay(o, 'RECEIVED');
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: o.id, action: 'PAYMENT_STATUS' } })).toBe(1);
      // The order's maker cannot release it (maker-checker).
      expect((await api(admin).post(`/orders/invoice-clearance/${r.id}/release`, { rowVersion: r.rowVersion })).body.code).toBe('MAKER_CHECKER');
      const emit = jest.spyOn(t.app.get(EventEmitter2), 'emitAsync');
      const ok = await api(releaser).post(`/orders/invoice-clearance/${r.id}/release`, { rowVersion: r.rowVersion });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ status: 'RELEASED', override: false, stop: null });
      expect(emit).toHaveBeenCalledWith('invoice.cleared', expect.objectContaining({ orderId: o.id, override: false }));
      expect((await api(releaser).post(`/orders/invoice-clearance/${r.id}/release`, { rowVersion: ok.body.rowVersion })).body.code).toBe('ALREADY_RELEASED');
    });

    it('a credit client is released on its credit terms: no overdue bill, within its credit limit (4b)', async () => {
      const o = await confirmed({ creditDays: 30 });
      const r = await requestOf(o.id);
      const party = (await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } })).partyId;
      await t.prisma.party.update({ where: { id: party }, data: { creditLimit: 1 } });
      try {
        expect((await api(releaser).post(`/orders/invoice-clearance/${r.id}/release`, { rowVersion: r.rowVersion })).body.code).toBe('CREDIT_LIMIT_EXCEEDED');
      } finally {
        await t.prisma.party.update({ where: { id: party }, data: { creditLimit: null } });
      }
      const ok = await api(releaser).post(`/orders/invoice-clearance/${r.id}/release`, { rowVersion: r.rowVersion });
      expect(ok.body).toMatchObject({ status: 'RELEASED', paymentBasis: 'CREDIT_TERMS' });
    });

    it('01 #40: the payment-received marker on the order is what Invoice Clearance reads until Phase 4', async () => {
      const o = await confirmed();
      const row = () => api(control).get('/orders/invoice-clearance').then((r) => r.body.items.find((x: Doc) => x.orderId === o.id));
      expect((await row()).stop.code).toBe('PAYMENT_NOT_RECEIVED');
      // Only ord.payment_status.edit marks it: Support (order control) and Billing cannot.
      const before = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
      expect((await api(control).put(`/orders/${o.id}/payment-status`, { rowVersion: before.rowVersion, paymentStatus: 'RECEIVED' })).status).toBe(403);
      expect((await api(accounts).put(`/orders/${o.id}/payment-status`, { rowVersion: before.rowVersion, paymentStatus: 'PAID' })).status).toBe(400);
      await pay(o, 'RECEIVED');
      const after = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
      expect(after.paymentStatus).toBe('RECEIVED');
      expect((await row()).stop).toBeNull();
      // Back to pending, the stop returns.
      await pay(o, 'PENDING');
      expect((await row()).stop.code).toBe('PAYMENT_NOT_RECEIVED');
    });

    it('only ord.invoice_clearance.override passes the stop, with a reason, logged in sys_override_log and the Audit view', async () => {
      const o = await confirmed();
      const r = await requestOf(o.id);
      expect((await api(releaser).post(`/orders/invoice-clearance/${r.id}/override`, { rowVersion: r.rowVersion, reason: 'x' })).status).toBe(403);
      expect((await api(admin2).post(`/orders/invoice-clearance/${r.id}/override`, { rowVersion: r.rowVersion })).body.code).toBe('REASON_REQUIRED');
      expect((await api(admin).post(`/orders/invoice-clearance/${r.id}/override`, { rowVersion: r.rowVersion, reason: 'Owner approved' })).body.code).toBe('MAKER_CHECKER');
      const emit = jest.spyOn(t.app.get(EventEmitter2), 'emitAsync');
      const res = await api(admin2).post(`/orders/invoice-clearance/${r.id}/override`, { rowVersion: r.rowVersion, reason: 'Sample: owner approved despatch against a cheque' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: 'OVERRIDDEN', override: true, overrideReason: 'Sample: owner approved despatch against a cheque' });
      expect(emit).toHaveBeenCalledWith('invoice.cleared', expect.objectContaining({ orderId: o.id, override: true }));
      const log = await t.prisma.overrideLog.findFirstOrThrow({ where: { tenantId: co.id, entityId: o.id } });
      expect(log).toMatchObject({ rule: 'invoice_clearance', docNo: o.docNo, reason: 'Sample: owner approved despatch against a cheque' });
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: r.id, action: 'OVERRIDE' } })).toBe(1);
      const view = await api(admin).get('/audit/overrides');
      expect(view.body.items).toEqual(expect.arrayContaining([expect.objectContaining({ docNo: o.docNo, approver: expect.stringContaining('admintwo') })]));
      expect((await api(billing).get('/audit/overrides')).status).toBe(403);
    });
  });

  describe('Invoice Entry', () => {
    let first: Doc;

    it('makes a draft from a released order: GST by state, totals and round-off, no number yet', async () => {
      const order = await released();
      // The new-invoice order picker lists released orders with something left to invoice; a pending one is not there.
      const pending = await confirmed();
      const eligible = (await api(billing).get('/dispatch/invoices/eligible')).body.map((o: Doc) => o.id);
      expect(eligible).toContain(order.id);
      expect(eligible).not.toContain(pending.id);
      const res = await api(billing).post('/dispatch/invoices', invoiceBody(order, { lines: [{ orderLineId: order.lines[0].id, qty: 1 }] }));
      expect(res.status).toBe(201);
      // 1 x 1000.30 at 18 %: CGST 90.03 + SGST 90.03 = 180.06; 1180.36 rounds to 1180.00
      expect(res.body).toMatchObject({
        status: 'DR', docNo: null, gstin: '24AAACS1234F1Z5', intraState: true, invoiceType: 'GST_TAX', taxableTotal: '1000.3', cgstTotal: '90.02', sgstTotal: '90.03',
        igstTotal: '0', grandTotal: '1180.35', roundOff: '-0.35', invoiceTotal: '1180', transporterName: 'Sample Roadways',
      });
      expect(res.body.lines[0]).toMatchObject({ qty: '1', gstRate: '18' });
      expect(JSON.stringify(res.body)).not.toMatch(/costPrice|purchaseRate/);
      first = res.body;
      // The order line has 1 left: 2 cannot be invoiced on another draft.
      expect((await api(billing).post('/dispatch/invoices', invoiceBody(order, { lines: [{ orderLineId: order.lines[0].id, qty: 2 }] }))).body.code).toBe('QTY_ABOVE_PENDING');
      expect((await api(billing).post('/dispatch/invoices', invoiceBody(order, { invoiceType: 'GST_OGS' }))).body.code).toBe('INVALID_INVOICE_TYPE');
      expect((await api(billing).post('/dispatch/invoices', invoiceBody(order, { invoiceType: 'FREE_REPLACEMENT' }))).body.code).toBe('INVALID_INVOICE_TYPE');
      expect((await api(billing).post('/dispatch/invoices', invoiceBody(order, { docDate: '2026-06-30' }))).body.code).toBe('DATE_BEFORE_ORDER');
    });

    it('uses the GST rate in force on the invoice date', async () => {
      const order = await released();
      const res = await api(billing).post('/dispatch/invoices', invoiceBody(order, { docDate: '2026-10-05', lines: [{ orderLineId: order.lines[1].id, qty: 1 }] }));
      expect(res.body.lines[0].gstRate).toBe('28');
      expect(res.body).toMatchObject({ taxableTotal: '250', taxTotal: '70', invoiceTotal: '320' });
      expect((await act(admin, res.body, 'cancel', { reason: 'Sample: test only' })).body.status).toBe('CN');
    });

    it('01 #41: the tax category sits on the HSN code with an item override; non-taxable lines get 0% GST and are totalled apart', async () => {
      const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
      expect((await api(admin).post('/masters/hsn', { code: '84819091', description: 'Sample bad category', taxId: tax18.id, taxCategory: 'BOGUS' })).status).toBe(400);
      const exemptHsn = await api(admin).post('/masters/hsn', { code: '84819090', description: 'Sample exempt parts', taxId: tax18.id, taxCategory: 'EXEMPT' });
      expect(exemptHsn.status).toBe(201);
      expect(exemptHsn.body.taxCategory).toBe('EXEMPT');
      const exempt = await api(admin).post('/masters/items', { code: 'INV-EXEMPT', name: 'Sample Exempt Part', uomId: co.uomId, hsnId: exemptHsn.body.id, salesRate: 500 });
      expect(exempt.status).toBe(201);
      expect(exempt.body.taxCategory).toBeNull();
      // On a taxable HSN code, the item's own category wins.
      const pumpHsn = (await t.prisma.item.findUniqueOrThrow({ where: { id: pump } })).hsnId;
      const nil = await api(admin).post('/masters/items', { code: 'INV-NIL', name: 'Sample Nil Rated Part', uomId: co.uomId, hsnId: pumpHsn, salesRate: 100, taxCategory: 'NIL_RATED' });
      expect(nil.body.taxCategory).toBe('NIL_RATED');
      expect((await api(admin).post('/masters/items', { code: 'INV-BAD', name: 'X', uomId: co.uomId, taxCategory: 'BOGUS' })).status).toBe(400);

      const order = await released({ lines: [{ itemId: pump, qty: 1, listRate: 1000 }, { itemId: exempt.body.id, qty: 1, listRate: 500 }, { itemId: nil.body.id, qty: 2, listRate: 100 }] });
      const from = (await api(billing).get(`/dispatch/invoices/from-order/${order.id}`)).body;
      expect(from.lines.map((l: Doc) => l.taxCategory)).toEqual(['TAXABLE', 'EXEMPT', 'NIL_RATED']);
      const res = await api(billing).post('/dispatch/invoices', invoiceBody(order));
      expect(res.status).toBe(201);
      expect(res.body.lines.map((l: Doc) => [l.taxCategory, l.gstRate])).toEqual([['TAXABLE', '18'], ['EXEMPT', '0'], ['NIL_RATED', '0']]);
      // 1000 taxable at 18% = 180 tax; 500 + 200 = 700 reported apart; total 1880.
      expect(res.body).toMatchObject({ taxableTotal: '1000', nonTaxableTotal: '700', taxTotal: '180', grandTotal: '1880', invoiceTotal: '1880' });
      expect((await act(admin, res.body, 'cancel', { reason: 'Sample: test only' })).body.status).toBe('CN');
    });

    it('01 #41 everywhere: the same lines give the same totals on a quotation, proforma, order and invoice', async () => {
      const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
      const pumpHsn = (await t.prisma.item.findUniqueOrThrow({ where: { id: pump } })).hsnId!;
      const nonGstHsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '27101990', description: 'Sample non-GST goods', taxId: tax18.id, taxCategory: 'NON_GST' } });
      await t.prisma.hsnRate.create({ data: { tenantId: co.id, hsnId: nonGstHsn.id, taxId: tax18.id, effectiveFrom: new Date('2025-01-01') } });
      const mk = (code: string, hsnId: string, taxCategory?: string) =>
        t.prisma.item.create({ data: { tenantId: co.id, code, name: `Sample ${code}`, uomId: co.uomId, hsnId, salesRate: 100, purchaseRate: 50, taxCategory } }).then((i) => i.id);
      const nonGst = await mk('ALL-NONGST', nonGstHsn.id);
      const zero = await mk('ALL-ZERO', pumpHsn, 'ZERO_RATED'); // the item's override wins over a taxable code
      const exempt = await mk('ALL-EXEMPT', nonGstHsn.id, 'EXEMPT'); // and over a non-GST code
      const lines = [
        { itemId: pump, qty: 3, listRate: 333.33, discPct: 5 }, { itemId: nonGst, qty: 2, listRate: 125.5 },
        { itemId: zero, qty: 1, listRate: 999.99, discPct: 2.5 }, { itemId: exempt, qty: 4, listRate: 10.01 }, { itemId: valve, qty: 1, listRate: 250 },
      ];
      const categories = ['TAXABLE', 'NON_GST', 'ZERO_RATED', 'EXEMPT', 'TAXABLE'];
      const keys = ['subTotal', 'discountTotal', 'taxableTotal', 'nonTaxableTotal', 'cgstTotal', 'sgstTotal', 'igstTotal', 'taxTotal', 'grandTotal'];
      const totals = (d: Doc) => Object.fromEntries(keys.map((k) => [k, Number(d[k])]));
      const lineTax = (d: Doc) => d.lines.map((l: Doc) => [l.taxCategory, Number(l.gstRate), Number(l.amount), Number(l.cgstAmount) + Number(l.sgstAmount) + Number(l.igstAmount)]);

      for (const [partyId, invoiceType] of [[local, 'GST_TAX'], [away, 'GST_OGS']]) {
        const q = await api(admin).post('/sales/quotations', { docDate: '2026-07-01', partyId, lines });
        expect(q.status).toBe(201);
        const rel = await released({ partyId, lines });
        const order = (await api(admin).get(`/orders/${rel.id}`)).body;
        const pf = await api(admin).post(`/sales/proformas/from-order/${rel.id}`, { docDate: '2026-07-02' });
        expect(pf.status).toBe(201);
        const inv = await api(billing).post('/dispatch/invoices', invoiceBody(rel, { invoiceType }));
        expect(inv.status).toBe(201);

        expect(q.body.lines.map((l: Doc) => l.taxCategory)).toEqual(categories);
        // Taxable: 3 x 316.6635 = 949.99 and 250 at 18% (171 + 45). Apart at 0% GST: 251 + 974.99 + 40.04.
        expect(totals(q.body)).toMatchObject({ taxableTotal: 1199.99, nonTaxableTotal: 1266.03, taxTotal: 216, grandTotal: 2682.02 });
        for (const d of [order, pf.body, inv.body]) {
          expect(totals(d)).toEqual(totals(q.body));
          expect(lineTax(d)).toEqual(lineTax(q.body));
        }
        expect(order.taxPanel.every((r: Doc) => r.rate === (partyId === local ? 9 : 18))).toBe(true);
        expect((await act(admin, inv.body, 'cancel', { reason: 'Sample: test only' })).body.status).toBe('CN');
      }
    });

    it('maker-checker: the maker cannot issue or reject; another approver numbers it from the GSTIN series; stale saves get 409', async () => {
      const s = (await act(billing, first, 'submit')).body;
      expect(s.status).toBe('SB');
      expect((await act(billing, s, 'approve')).status).toBe(403); // no approve right
      const makerApprover = await makeRole(t.prisma, co.id, ['dis.invoice.view', 'dis.invoice.create', 'dis.invoice.edit', 'dis.invoice.approve'], { name: 'Billing head' });
      const head = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [makerApprover], 'billhead'))).accessToken;
      const own = await api(head).post('/dispatch/invoices', invoiceBody(await released(), {}));
      const ownS = (await act(head, own.body, 'submit')).body;
      expect((await act(head, ownS, 'approve')).status).toBe(403); // maker cannot approve own invoice
      await t.prisma.rolePermission.create({ data: { tenantId: co.id, roleId: makerApprover, permission: 'dis.invoice.cancel' } });
      // Maker-checker on reject: the same rule as approve, audited outside the transaction.
      const rj = await act(head, ownS, 'reject', { reason: 'Sample: own invoice' });
      expect(rj.status).toBe(403);
      expect(rj.body).toMatchObject({ code: 'MAKER_CHECKER', message: 'You entered this document, so another user must reject it' });
      expect(await t.prisma.auditLog.count({ where: { entityId: ownS.id, action: 'REJECT_REFUSED' } })).toBe(1);
      expect((await act(head, ownS, 'cancel', { reason: 'Sample: entered in error' })).body.status).toBe('CN'); // the maker may still cancel
      expect((await act(approver, s, 'approve', { rowVersion: s.rowVersion - 1 })).status).toBe(409);
      expect((await api(billing).put(`/dispatch/invoices/${s.id}`, { ...invoiceBody({ id: s.orderId, lines: [] }), lines: [{ orderLineId: s.lines[0].orderLineId, qty: 1 }], rowVersion: s.rowVersion })).body.code).toBe('INVALID_STATUS');
      const emit = jest.spyOn(t.app.get(EventEmitter2), 'emitAsync');
      const a = await act(approver, s, 'approve');
      expect(a.status).toBe(200);
      expect(a.body).toMatchObject({ status: 'AU', docNo: 'INV/2627/0001' });
      expect(a.body.docNo.length).toBeLessThanOrEqual(16);
      expect(emit).toHaveBeenCalledWith('invoice.issued', expect.objectContaining({ invoiceId: s.id, docNo: 'INV/2627/0001', gstin: '24AAACS1234F1Z5' }));
      first = a.body;
    });

    it('moves the order A to PE on the first invoice and PE to E when everything is invoiced', async () => {
      expect((await t.prisma.order.findUniqueOrThrow({ where: { id: first.orderId } })).status).toBe('PE');
      const order = await t.prisma.order.findUniqueOrThrow({ where: { id: first.orderId }, include: { lines: { orderBy: { seq: 'asc' } } } });
      const rest = await issue(invoiceBody(order, { lines: [{ orderLineId: order.lines[0].id, qty: 1 }, { orderLineId: order.lines[1].id, qty: 4 }] }));
      expect(rest.docNo).toBe('INV/2627/0002');
      expect((await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('E');
      const moves = await t.prisma.auditLog.findMany({ where: { tenantId: co.id, entityId: order.id, action: { in: ['PART_EXECUTE', 'EXECUTE'] } }, orderBy: { createdAt: 'asc' } });
      expect(moves.map((m) => m.after)).toEqual([{ status: 'PE' }, { status: 'E' }]);
      // Executed: an issued invoice is no longer cancelled (credit note in Phase 4); a reason is required anyway.
      expect((await act(admin, rest, 'cancel')).body.code).toBe('INVALID_STATUS');
      expect((await act(admin, rest, 'cancel', { reason: 'Sample' })).body.code).toBe('INVALID_STATUS');
      // A whole order invoiced at once goes A, PE, E along allowed transitions.
      const whole = await released();
      await issue(invoiceBody(whole));
      expect((await t.prisma.order.findUniqueOrThrow({ where: { id: whole.id } })).status).toBe('E');
    });

    it('reject and cancel need a reason; a rejected invoice is changed and submitted again', async () => {
      const order = await released();
      const d = (await api(billing).post('/dispatch/invoices', invoiceBody(order))).body;
      const s = (await act(billing, d, 'submit')).body;
      expect((await act(approver, s, 'reject')).body.code).toBe('REASON_REQUIRED');
      const r = (await act(approver, s, 'reject', { reason: 'Sample: wrong vehicle' })).body;
      expect(r).toMatchObject({ status: 'RJ', reason: 'Sample: wrong vehicle' });
      const e = await api(billing).put(`/dispatch/invoices/${r.id}`, { ...invoiceBody(order, { vehicleNo: 'GJ01CD5678' }), rowVersion: r.rowVersion });
      expect(e.body).toMatchObject({ status: 'DR', vehicleNo: 'GJ01CD5678' });
      expect((await act(billing, e.body, 'cancel', { reason: 'x' })).status).toBe(403); // no cancel right
      expect((await act(admin, e.body, 'cancel')).body.code).toBe('REASON_REQUIRED');
      expect((await act(admin, e.body, 'cancel', { reason: 'Sample: raised by mistake' })).body.status).toBe('CN');
      // A cancelled invoice gives the quantity back.
      expect((await api(billing).post('/dispatch/invoices', invoiceBody(order))).status).toBe(201);
    });

    it('numbers per GSTIN: branches on one GSTIN share the series, another GSTIN has its own', async () => {
      const last = await t.prisma.invoice.findMany({ where: { tenantId: co.id, gstin: '24AAACS1234F1Z5', status: 'AU' }, select: { docNo: true } });
      const max = Math.max(...last.map((x) => Number(x.docNo!.split('/')[2])));
      const wk = await issue(invoiceBody(await released({}, 'WK')), 'WK');
      expect(wk).toMatchObject({ docNo: `INV/2627/${String(max + 1).padStart(4, '0')}`, gstin: '24AAACS1234F1Z5' });
      // PN is in Maharashtra: a Gujarat customer is another state, so IGST on a GST OGS invoice; its own series.
      const pnOrder = await released({}, 'PN');
      const pn = await issue(invoiceBody(pnOrder, { invoiceType: 'GST_OGS' }), 'PN');
      expect(pn).toMatchObject({ docNo: 'INV/2627/0001', gstin: '27AAACS1234F1Z9', intraState: false, cgstTotal: '0' });
      expect(Number(pn.igstTotal)).toBeGreaterThan(0);
    });

    it('a customer in another state is invoiced with IGST', async () => {
      const order = await released({ partyId: away });
      const res = await api(billing).post('/dispatch/invoices', invoiceBody(order, { invoiceType: 'GST_OGS' }));
      expect(res.body).toMatchObject({ intraState: false, cgstTotal: '0', sgstTotal: '0' });
      expect(Number(res.body.igstTotal)).toBeCloseTo(Number(res.body.taxableTotal) * 0.18, 1);
    });

    it('an order with invoices can no longer be changed', async () => {
      const o = await t.prisma.order.findUniqueOrThrow({ where: { id: first.orderId } });
      expect((await t.prisma.invoice.count({ where: { orderId: o.id } }))).toBeGreaterThan(0);
      // Executed orders cannot be held; the refusal comes from the status rules or the invoice guard.
      const res = await api(admin).post(`/orders/${o.id}/hold`, { rowVersion: o.rowVersion, reason: 'Sample' });
      expect(res.status).toBe(400);
    });

    it('My work lists submitted invoices for their approver', async () => {
      const d = (await api(billing).post('/dispatch/invoices', invoiceBody(await released()))).body;
      await act(billing, d, 'submit');
      const mw = await api(approver).get('/my-work');
      const group = mw.body.groups.find((g: { type: string }) => g.type === 'dis.invoice');
      expect(group.items.map((i: { id: string }) => i.id)).toContain(d.id);
    });
  });

  describe('isolation and scope', () => {
    it('tenant isolation: another company sees nothing and changes nothing', async () => {
      const other = await makeTenant(t.prisma, 'Other Invoice Co');
      await t.prisma.branch.update({ where: { id: other.branchId }, data: { gstin: '24AAACO9999F1Z1' } });
      const otherAdmin = (await signIn(t, other.code, other.admin)).accessToken;
      const inv = await t.prisma.invoice.findFirstOrThrow({ where: { tenantId: co.id, status: 'AU' } });
      const req = await t.prisma.invoiceClearance.findFirstOrThrow({ where: { tenantId: co.id } });
      expect((await api(otherAdmin).get(`/dispatch/invoices/${inv.id}`)).status).toBe(404);
      expect((await api(otherAdmin).post(`/dispatch/invoices/${inv.id}/cancel`, { rowVersion: inv.rowVersion, reason: 'x' })).status).toBe(404);
      expect((await api(otherAdmin).get(`/dispatch/invoices/from-order/${inv.orderId}`)).status).toBe(404);
      expect((await api(otherAdmin).post('/dispatch/invoices', { orderId: inv.orderId, invoiceType: 'GST_TAX', docDate: '2026-07-20', lines: [{ orderLineId: inv.orderId, qty: 1 }] })).status).toBe(404);
      expect((await api(otherAdmin).get(`/orders/invoice-clearance/${req.id}`)).status).toBe(404);
      expect((await api(otherAdmin).post(`/orders/invoice-clearance/${req.id}/override`, { rowVersion: req.rowVersion, reason: 'x' })).status).toBe(404);
      expect((await api(otherAdmin).put(`/orders/${inv.orderId}/payment-status`, { rowVersion: 1, paymentStatus: 'RECEIVED' })).status).toBe(404);
      expect((await api(otherAdmin).get('/dispatch/invoices')).body.items).toEqual([]);
      expect((await api(otherAdmin).get('/orders/invoice-clearance')).body.items).toEqual([]);
      expect((await api(otherAdmin).get('/audit/overrides')).body.items).toEqual([]);
    });

    it('branch scope: an invoice of one branch is not seen from another', async () => {
      const inv = await t.prisma.invoice.findFirstOrThrow({ where: { tenantId: co.id, branch: { code: 'HO' } } });
      expect((await api(admin, 'WK').get(`/dispatch/invoices/${inv.id}`)).status).toBe(404);
      expect((await api(admin, 'WK').get('/dispatch/invoices')).body.items.map((i: Doc) => i.id)).not.toContain(inv.id);
    });

    it('Sales scope: a user limited to own parties sees only their parties\' invoices and clearance requests', async () => {
      const limited = await makeRole(t.prisma, co.id, ['dis.invoice.view', 'ord.invoice_clearance.view'], { name: 'Own parties only' });
      await t.prisma.role.update({ where: { id: limited }, data: { ownPartiesOnly: true } });
      const rep = await makeUser(t.prisma, co.id, [limited], 'invrep');
      const tok = (await signIn(t, co.code, rep)).accessToken;
      const inv = await t.prisma.invoice.findFirstOrThrow({ where: { tenantId: co.id, branch: { code: 'HO' }, partyId: local } });
      expect((await api(tok).get(`/dispatch/invoices/${inv.id}`)).status).toBe(404);
      expect((await api(tok).get('/dispatch/invoices')).body.items).toEqual([]);
      expect((await api(tok).get('/orders/invoice-clearance?status=RELEASED')).body.items).toEqual([]);
      await t.prisma.party.update({ where: { id: local }, data: { marketingUserId: rep.id } });
      expect((await api(tok).get(`/dispatch/invoices/${inv.id}`)).status).toBe(200);
      await t.prisma.party.update({ where: { id: local }, data: { marketingUserId: null } });
    });
  });
});
