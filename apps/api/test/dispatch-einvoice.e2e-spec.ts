import { allowDispatchWithoutStock, bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 2 slice 2d-2: Dispatch Challan (one click from a released order, one click to the invoice, DC numbering,
 * maker-checker, cancel with a reason, the setting challanRequiredBeforeInvoice on and off), dispatch serial numbers
 * (register, never dispatched twice, released on cancel) and the e-invoice / e-way bill jobs with the FAKE GSP
 * (queued on issue, never blocking, retries, failure leaves the invoice usable in the pending-IRN list, retry, IRN
 * cancel). Tenant isolation, stale rowVersion, credentials never returned or logged. Sample data only.
 */
describe('Dispatch Challan, serials and e-invoice (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let approver: string;
  let control: string;
  let releaser: string;
  let accounts: string;
  let billing: string;
  let viewer: string; // dis.invoice.view and dis.einvoice.view only
  let b2b: string; // registered customer: e-invoice applies
  let pump: string;
  let valve: string;
  let other: { co: TestTenant; admin: string };

  const H = (token: string) => ({ ...bearer(token), 'X-Branch': 'HO', 'X-FY': '2627' });
  const api = (token: string) => ({
    get: (p: string) => t.http().get(`/api/v1${p}`).set(H(token)),
    post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H(token)).send(b),
    put: (p: string, b: object) => t.http().put(`/api/v1${p}`).set(H(token)).send(b),
  });
  type Doc = { id: string; rowVersion: number; [k: string]: any };
  const act = (token: string, kind: 'challans' | 'invoices', d: Doc, action: string, body: object = {}) => api(token).post(`/dispatch/${kind}/${d.id}/${action}`, { rowVersion: d.rowVersion, ...body });
  const fresh = async (kind: 'challans' | 'invoices', id: string) => (await api(admin).get(`/dispatch/${kind}/${id}`)).body as Doc;
  const until = async (check: () => Promise<boolean>, ms = 10_000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (await check()) return; await new Promise((r) => setTimeout(r, 50)); }
    throw new Error('timed out waiting for the background job');
  };
  const einvoiceStatus = async (id: string) => (await t.prisma.invoice.findUniqueOrThrow({ where: { id } })).einvoiceStatus;

  /** An order authorised, cleared at gate 1, paid and released by Invoice Clearance. */
  const released = async (lines = [{ itemId: '', qty: 2, listRate: 1000 }]) => {
    const o = await api(admin).post('/orders', {
      docDate: '2026-07-01', deliveryDate: '2026-09-15', partyId: b2b, poNo: 'PO-DC-1', poDate: '2026-06-28', orderType: 'PR_STD',
      lines: lines.map((l) => ({ ...l, itemId: l.itemId || pump })),
    });
    expect(o.status).toBe(201);
    const a = (await api(approver).post(`/orders/${o.body.id}/approve`, { rowVersion: o.body.rowVersion })).body;
    const c = await api(control).post(`/orders/${a.id}/clear`, { rowVersion: a.rowVersion, paymentTermsConfirmed: true, advanceReceived: 0, confirmedAmount: Number(a.grandTotal) });
    expect(c.status).toBe(200);
    const ord = await t.prisma.order.findUniqueOrThrow({ where: { id: o.body.id } });
    expect((await api(accounts).put(`/orders/${ord.id}/payment-status`, { rowVersion: ord.rowVersion, paymentStatus: 'RECEIVED' })).status).toBe(200);
    const r = await t.prisma.invoiceClearance.findUniqueOrThrow({ where: { orderId: ord.id } });
    expect((await api(releaser).post(`/orders/invoice-clearance/${r.id}/release`, { rowVersion: r.rowVersion })).status).toBe(200);
    return t.prisma.order.findUniqueOrThrow({ where: { id: ord.id }, include: { lines: { orderBy: { seq: 'asc' } } } });
  };
  /** A challan made in one click from the order, submitted by billing and issued by the approver. */
  const issuedChallan = async (orderId: string): Promise<Doc> => {
    const d = await api(billing).post(`/dispatch/challans/from-order/${orderId}`);
    expect(d.status).toBe(201);
    const s = (await act(billing, 'challans', d.body, 'submit')).body;
    const a = await act(approver, 'challans', s, 'approve');
    expect(a.body.status).toBe('AU');
    return a.body;
  };
  const issueInvoice = async (draft: Doc): Promise<Doc> => {
    const s = (await act(billing, 'invoices', draft, 'submit')).body;
    const a = await act(approver, 'invoices', s, 'approve');
    expect(a.status).toBe(200);
    expect(a.body.status).toBe('AU');
    return a.body;
  };
  const setSettings = async (patch: object) => {
    const s = (await api(admin).get('/settings')).body;
    const r = await api(admin).put('/settings', { rowVersion: s.rowVersion, ...patch });
    expect(r.status).toBe(200);
    return r.body;
  };

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Dispatch Co');
    const gujarat = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '24' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId: gujarat, gstin: '24AAACS1234F1Z5' } });
    await allowDispatchWithoutStock(t.prisma, co.id);
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    b2b = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-B2B', name: 'Sample Registered Buyer', type: 'CUSTOMER', stateId: gujarat, gstin: '24AABCS9999K1Z1' } })).id;
    const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
    const hsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '84137010', description: 'Sample pumps', taxId: tax18.id } });
    await t.prisma.hsnRate.create({ data: { tenantId: co.id, hsnId: hsn.id, taxId: tax18.id, effectiveFrom: new Date('2025-01-01') } });
    pump = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'DC-PUMP', name: 'Sample Pump', uomId: co.uomId, hsnId: hsn.id, salesRate: 1000, purchaseRate: 600 } })).id;
    valve = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'DC-VALVE', name: 'Sample Valve', uomId: co.uomId, hsnId: hsn.id, salesRate: 250, purchaseRate: 100 } })).id;

    const head = await makeRole(t.prisma, co.id, ['ord.order.view', 'ord.order.approve', 'dis.invoice.view', 'dis.invoice.approve', 'dis.challan.view', 'dis.challan.approve'], { name: 'Approver' });
    approver = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [head], 'approver'))).accessToken;
    control = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.order_control], 'control'))).accessToken;
    const rel = await makeRole(t.prisma, co.id, ['ord.order.view', 'ord.invoice_clearance.view', 'ord.invoice_clearance.approve'], { name: 'Clearance release' });
    releaser = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [rel], 'releaser'))).accessToken;
    accounts = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.accounts], 'accounts'))).accessToken;
    billing = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.billing], 'billing'))).accessToken;
    const look = await makeRole(t.prisma, co.id, ['dis.invoice.view', 'dis.einvoice.view'], { name: 'Viewer' });
    viewer = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [look], 'viewer'))).accessToken;

    const oco = await makeTenant(t.prisma, 'Other Co');
    other = { co: oco, admin: (await signIn(t, oco.code, oco.admin)).accessToken };
  });
  afterAll(() => t.close());

  describe('Dispatch Challan', () => {
    it('one click from a released order, DC number on approval, maker-checker (maker cannot approve or reject), then one click to the invoice', async () => {
      const order = await released([{ itemId: pump, qty: 2, listRate: 1000 }, { itemId: valve, qty: 4, listRate: 250 }]);
      const draft = await api(admin).post(`/dispatch/challans/from-order/${order.id}`);
      expect(draft.status).toBe(201);
      expect(draft.body).toMatchObject({ status: 'DR', challanType: 'AGAINST_ORDER', docNo: null, partyId: b2b, totalQty: '6', totalValue: '3000' });
      expect(draft.body.lines.map((l: Doc) => Number(l.qty))).toEqual([2, 4]);
      // Nothing left for a second challan while this one is live.
      expect((await api(admin).post(`/dispatch/challans/from-order/${order.id}`)).body.code).toBe('NOTHING_TO_DISPATCH');
      // Keep one valve back, so the order stays part executed and its invoice can be cancelled below.
      const edited = await api(admin).put(`/dispatch/challans/${draft.body.id}`, { rowVersion: draft.body.rowVersion, challanType: 'AGAINST_ORDER', orderId: order.id, docDate: '2026-07-15', lines: [{ orderLineId: order.lines[0].id, qty: 2 }, { orderLineId: order.lines[1].id, qty: 3 }] });
      expect(edited.status).toBe(200);
      const s = (await act(admin, 'challans', edited.body, 'submit')).body;
      expect(s.status).toBe('SB');
      // The maker cannot approve their own challan.
      expect((await act(admin, 'challans', s, 'approve')).body.code).toBe('MAKER_CHECKER');
      // Maker-checker on reject: the same rule as approve, audited outside the transaction.
      const rj = await act(admin, 'challans', s, 'reject', { reason: 'Sample: own challan' });
      expect(rj.status).toBe(403);
      expect(rj.body).toMatchObject({ code: 'MAKER_CHECKER', message: 'You entered this document, so another user must reject it' });
      expect(await t.prisma.auditLog.count({ where: { entityId: s.id, action: 'REJECT_REFUSED' } })).toBe(1);
      expect((await act(billing, 'challans', s, 'approve')).status).toBe(403);
      const a = await act(approver, 'challans', s, 'approve');
      expect(a.body).toMatchObject({ status: 'AU', docNo: `${co.code}/DC/00001/2627` });
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: s.id, action: 'ISSUE' } })).toBe(1);

      const inv = await api(billing).post(`/dispatch/challans/${a.body.id}/invoice`);
      expect(inv.status).toBe(201);
      expect(inv.body).toMatchObject({ status: 'DR', challanId: a.body.id, orderId: order.id, invoiceType: 'GST_TAX' });
      expect(inv.body.lines.map((l: Doc) => [Number(l.qty), !!l.challanLineId])).toEqual([[2, true], [3, true]]);
      // Only once per challan; the challan cannot be cancelled while its invoice is live.
      expect((await api(billing).post(`/dispatch/challans/${a.body.id}/invoice`)).body.code).toBe('CHALLAN_NOT_INVOICEABLE');
      expect((await act(admin, 'challans', await fresh('challans', a.body.id), 'cancel', { reason: 'Sample' })).body.code).toBe('INVALID_STATUS');
      // The invoice from a challan keeps exactly its lines.
      const changed = await api(billing).put(`/dispatch/invoices/${inv.body.id}`, { rowVersion: inv.body.rowVersion, orderId: order.id, challanId: a.body.id, invoiceType: 'GST_TAX', docDate: inv.body.docDate.slice(0, 10), lines: [{ orderLineId: order.lines[0].id, qty: 1 }] });
      expect(changed.body.code).toBe('CHALLAN_LINES_DIFFER');
      await issueInvoice(inv.body);
      // Cancel the invoice first, then the challan with a reason.
      expect((await act(admin, 'invoices', await fresh('invoices', inv.body.id), 'cancel', { reason: 'Sample wrong rate' })).body.status).toBe('CN');
      const c = await fresh('challans', a.body.id);
      expect((await act(admin, 'challans', c, 'cancel')).body.code).toBe('REASON_REQUIRED');
      expect((await act(admin, 'challans', c, 'cancel', { reason: 'Goods not sent' })).body).toMatchObject({ status: 'CN', reason: 'Goods not sent' });
    });

    it('a challan needs a released order; one without an order needs a party and items', async () => {
      const o = await api(admin).post('/orders', { docDate: '2026-07-01', deliveryDate: '2026-09-15', partyId: b2b, poNo: 'PO-DC-2', poDate: '2026-06-28', orderType: 'PR_STD', lines: [{ itemId: pump, qty: 1, listRate: 1000 }] });
      expect(o.status).toBe(201);
      expect((await api(billing).post(`/dispatch/challans/from-order/${o.body.id}`)).body.code).toBe('ORDER_NOT_LIVE');
      const sample = await api(billing).post('/dispatch/challans', { challanType: 'SAMPLE', partyId: b2b, docDate: '2026-07-10', lines: [{ itemId: valve, qty: 1 }] });
      expect(sample.status).toBe(201);
      expect(sample.body).toMatchObject({ challanType: 'SAMPLE', orderId: null, totalValue: '250' });
      expect((await api(billing).post('/dispatch/challans', { challanType: 'SAMPLE', docDate: '2026-07-10', lines: [{ itemId: valve, qty: 1 }] })).body.code).toBe('PARTY_REQUIRED');
      expect((await api(billing).post('/dispatch/challans', { challanType: 'AGAINST_ORDER', partyId: b2b, docDate: '2026-07-10', lines: [{ itemId: valve, qty: 1 }] })).body.code).toBe('ORDER_REQUIRED');
      expect((await api(billing).post('/dispatch/challans', { challanType: 'SAMPLE', partyId: b2b, docDate: '2027-07-10', lines: [{ itemId: valve, qty: 1 }] })).body.code).toBe('DATE_OUTSIDE_YEAR');
      // A sample challan is never invoiced.
      const s = (await act(billing, 'challans', sample.body, 'submit')).body;
      const a = (await act(approver, 'challans', s, 'approve')).body;
      expect((await api(billing).post(`/dispatch/challans/${a.id}/invoice`)).body.code).toBe('CHALLAN_NOT_INVOICEABLE');
    });

    it('a stale rowVersion changes nothing (409)', async () => {
      const order = await released();
      const d = (await api(billing).post(`/dispatch/challans/from-order/${order.id}`)).body;
      const body = { challanType: 'AGAINST_ORDER', orderId: order.id, docDate: '2026-07-12', vehicleNo: 'GJ01AB1234', lines: [{ orderLineId: order.lines[0].id, qty: 1 }] };
      const ok = await api(billing).put(`/dispatch/challans/${d.id}`, { ...body, rowVersion: d.rowVersion });
      expect(ok.status).toBe(200);
      expect((await api(billing).put(`/dispatch/challans/${d.id}`, { ...body, rowVersion: d.rowVersion })).status).toBe(409);
      expect((await act(billing, 'challans', d, 'submit')).status).toBe(409);
      expect((await api(billing).put(`/dispatch/challans/${d.id}/serials`, { rowVersion: d.rowVersion, lines: [{ lineId: ok.body.lines[0].id, serials: ['SN-STALE'] }] })).status).toBe(409);
      expect((await fresh('challans', d.id)).vehicleNo).toBe('GJ01AB1234');
    });

    it('challanRequiredBeforeInvoice on: an invoice comes from an issued challan; off: directly from the order', async () => {
      const order = await released();
      const direct = { orderId: order.id, invoiceType: 'GST_TAX', docDate: '2026-07-20', lines: [{ orderLineId: order.lines[0].id, qty: 2 }] };
      await setSettings({ challanRequiredBeforeInvoice: true });
      try {
        const refused = await api(billing).post('/dispatch/invoices', direct);
        expect(refused.body).toMatchObject({ code: 'CHALLAN_REQUIRED', fieldErrors: [{ field: 'challanId' }] });
        const ch = await issuedChallan(order.id);
        const inv = await api(billing).post(`/dispatch/challans/${ch.id}/invoice`);
        expect(inv.status).toBe(201);
        await issueInvoice(inv.body);
      } finally {
        await setSettings({ challanRequiredBeforeInvoice: false });
      }
      const order2 = await released();
      const ok = await api(billing).post('/dispatch/invoices', { ...direct, orderId: order2.id, lines: [{ orderLineId: order2.lines[0].id, qty: 1 }] });
      expect(ok.status).toBe(201);
      expect(ok.body.challanId).toBeNull();
      // What is invoiced without a challan is not offered on a challan again.
      const ch = await api(billing).post(`/dispatch/challans/from-order/${order2.id}`);
      expect(ch.status).toBe(201);
      expect(ch.body.lines.map((l: Doc) => Number(l.qty))).toEqual([1]);
    });
  });

  describe('Dispatch serial numbers', () => {
    it('records serials per line, never twice, follows the challan to its invoice and is released on cancel', async () => {
      const order = await released([{ itemId: pump, qty: 2, listRate: 1000 }, { itemId: valve, qty: 1, listRate: 250 }]);
      const ch = (await api(billing).post('/dispatch/challans', { challanType: 'AGAINST_ORDER', orderId: order.id, docDate: '2026-07-15', lines: [{ orderLineId: order.lines[0].id, qty: 2 }] })).body;
      const lineId = ch.lines[0].id;
      expect((await api(billing).put(`/dispatch/challans/${ch.id}/serials`, { rowVersion: ch.rowVersion, lines: [{ lineId, serials: ['a1', 'a2', 'a3'] }] })).body.code).toBe('SERIALS_ABOVE_QTY');
      expect((await api(billing).put(`/dispatch/challans/${ch.id}/serials`, { rowVersion: ch.rowVersion, lines: [{ lineId, serials: ['A1', 'a1'] }] })).body.code).toBe('INVALID_SERIALS');
      expect((await api(viewer).put(`/dispatch/challans/${ch.id}/serials`, { rowVersion: ch.rowVersion, lines: [{ lineId, serials: ['A1'] }] })).status).toBe(403);
      const rec = await api(billing).put(`/dispatch/challans/${ch.id}/serials`, { rowVersion: ch.rowVersion, lines: [{ lineId, serials: ['sn-p-001', 'SN-P-002'] }] });
      expect(rec.status).toBe(200);
      expect(rec.body.lines[0].serials).toEqual(['SN-P-001', 'SN-P-002']);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: ch.id, action: 'SERIALS' } })).toBe(1);

      // Another dispatch of the same pump serial is refused, with where it went.
      const order2 = await released([{ itemId: pump, qty: 1, listRate: 1000 }]);
      const ch2 = (await api(billing).post(`/dispatch/challans/from-order/${order2.id}`)).body;
      const dup = await api(billing).put(`/dispatch/challans/${ch2.id}/serials`, { rowVersion: ch2.rowVersion, lines: [{ lineId: ch2.lines[0].id, serials: ['SN-P-002'] }] });
      expect(dup.status).toBe(409);
      expect(dup.body).toMatchObject({ code: 'SERIAL_ALREADY_DISPATCHED' });
      // The same serial text on another item is a different machine.
      expect(await t.prisma.dispatchSerial.count({ where: { tenantId: co.id, serialNo: 'SN-P-002', status: 'LIVE' } })).toBe(1);

      // An edit of the draft keeps the serials on the line; issue; the invoice made from it carries them.
      const s = (await act(billing, 'challans', rec.body, 'submit')).body;
      const a = (await act(approver, 'challans', s, 'approve')).body;
      const inv = (await api(billing).post(`/dispatch/challans/${a.id}/invoice`)).body;
      expect(inv.lines[0].serials).toEqual(['SN-P-001', 'SN-P-002']);
      expect((await api(billing).put(`/dispatch/invoices/${inv.id}/serials`, { rowVersion: inv.rowVersion, lines: [{ lineId: inv.lines[0].id, serials: ['X'] }] })).body.code).toBe('SERIALS_ON_CHALLAN');
      const issued = await issueInvoice(inv);
      const reg = await api(billing).get('/dispatch/serials?q=sn-p-00');
      expect(reg.status).toBe(200);
      expect(reg.body.items.map((r: Doc) => [r.serialNo, r.status, r.challan?.docNo, r.invoice?.docNo])).toEqual(
        expect.arrayContaining([['SN-P-001', 'LIVE', a.docNo, issued.docNo], ['SN-P-002', 'LIVE', a.docNo, issued.docNo]]),
      );
      expect((await api(billing).get(`/dispatch/serials?q=${encodeURIComponent(issued.docNo)}`)).body.total).toBe(2);

      // Cancelling the invoice gives the serials back to the challan; cancelling the challan releases them.
      await act(admin, 'invoices', await fresh('invoices', inv.id), 'cancel', { reason: 'Sample' });
      expect((await api(billing).get('/dispatch/serials?q=SN-P-001')).body.items[0]).toMatchObject({ status: 'LIVE', invoice: null });
      await act(admin, 'challans', await fresh('challans', a.id), 'cancel', { reason: 'Sample' });
      expect((await api(billing).get('/dispatch/serials?q=SN-P-001&status=RELEASED')).body.items[0]).toMatchObject({ status: 'RELEASED', releasedReason: 'Challan cancelled: Sample' });
      // Released: it may go out again.
      const again = await api(billing).put(`/dispatch/challans/${ch2.id}/serials`, { rowVersion: ch2.rowVersion, lines: [{ lineId: ch2.lines[0].id, serials: ['SN-P-002'] }] });
      expect(again.status).toBe(200);
    });

    it('serials on an invoice without a challan; a draft edit keeps them', async () => {
      const order = await released([{ itemId: pump, qty: 2, listRate: 1000 }]);
      const body = { orderId: order.id, invoiceType: 'GST_TAX', docDate: '2026-07-20', lines: [{ orderLineId: order.lines[0].id, qty: 2 }] };
      const inv = (await api(billing).post('/dispatch/invoices', body)).body;
      const rec = (await api(billing).put(`/dispatch/invoices/${inv.id}/serials`, { rowVersion: inv.rowVersion, lines: [{ lineId: inv.lines[0].id, serials: ['SN-INV-1', 'SN-INV-2'] }] })).body;
      const edited = await api(billing).put(`/dispatch/invoices/${inv.id}`, { ...body, rowVersion: rec.rowVersion, remarks: 'Sample edit' });
      expect(edited.status).toBe(200);
      expect(edited.body.lines[0].serials).toEqual(['SN-INV-1', 'SN-INV-2']);
      // Down to one unit while two serials are recorded: refused.
      expect((await api(billing).put(`/dispatch/invoices/${inv.id}`, { ...body, rowVersion: edited.body.rowVersion, lines: [{ orderLineId: order.lines[0].id, qty: 1 }] })).body.code).toBe('SERIALS_ABOVE_QTY');
    });
  });

  describe('E-invoice and e-way bill (FAKE GSP)', () => {
    const configure = (gsp: object) => setSettings({ gsp: { provider: 'FAKE', username: 'sample-gsp-user', enabled: true, maxAttempts: 2, irnCancelHours: 24, ...gsp } });
    afterAll(() => setSettings({ gsp: { provider: '', username: '', enabled: false } }));

    it('credentials are stored encrypted and never returned, logged or audited', async () => {
      const before = (await api(admin).get('/settings/gsp-credentials')).body;
      expect(before).toMatchObject({ hasPassword: false, rowVersion: 0 });
      expect((await api(billing).put('/settings/gsp-credentials', { rowVersion: 0, password: 'x' })).status).toBe(403);
      const saved = await api(admin).put('/settings/gsp-credentials', { rowVersion: 0, password: 'Sample-Pass-123', clientId: 'sample-client', clientSecret: 'Sample-Secret-456' });
      expect(saved.status).toBe(200);
      expect(saved.body).toMatchObject({ hasPassword: true, hasClientId: true, hasClientSecret: true, rowVersion: 1 });
      expect((await api(admin).put('/settings/gsp-credentials', { rowVersion: 0, password: 'again' })).status).toBe(409);
      const row = await t.prisma.gspCredential.findUniqueOrThrow({ where: { tenantId: co.id } });
      expect(row.secretEnc).not.toContain('Sample-Pass-123');
      const settings = await api(admin).get('/settings');
      const audit = await t.prisma.auditLog.findMany({ where: { tenantId: co.id, entity: 'gsp_credentials' } });
      for (const text of [JSON.stringify(saved.body), JSON.stringify(settings.body), JSON.stringify(audit)]) {
        expect(text).not.toContain('Sample-Pass-123');
        expect(text).not.toContain('Sample-Secret-456');
      }
      expect(audit[0].after).toEqual({ changed: ['password', 'clientId', 'clientSecret'] });
    });

    it('approval queues the job; the IRN, QR and e-way bill come back in the background; cancel cancels the IRN', async () => {
      await configure({});
      const order = await released();
      const draft = (await api(billing).post('/dispatch/invoices', { orderId: order.id, invoiceType: 'GST_TAX', docDate: '2026-07-20', vehicleNo: 'GJ01AB1234', transporterName: 'Sample Roadways', lines: [{ orderLineId: order.lines[0].id, qty: 1 }] })).body;
      const issued = await issueInvoice(draft);
      expect(['PENDING', 'GENERATED']).toContain(issued.einvoiceStatus);
      await until(async () => (await einvoiceStatus(issued.id)) === 'GENERATED');
      const inv = await fresh('invoices', issued.id);
      expect(inv.irn).toMatch(/^[0-9a-f]{64}$/);
      expect(inv.ackNo).toMatch(/^\d{15}$/);
      expect(inv.signedQr).toBeTruthy();
      expect(inv.ewayNo).toMatch(/^\d{12}$/);
      const jobs = await api(viewer).get(`/dispatch/invoices/${issued.id}/einvoice`);
      expect(jobs.body).toHaveLength(1);
      expect(jobs.body[0]).toMatchObject({ operation: 'GENERATE', provider: 'FAKE', status: 'SUCCESS', attempts: 1, irn: inv.irn, ewayNo: inv.ewayNo });
      expect(jobs.body[0].request).toMatchObject({ DocDtls: { No: issued.docNo }, BuyerDtls: { Gstin: '24AABCS9999K1Z1' }, EwbDtls: { VehNo: 'GJ01AB1234' } });
      expect(JSON.stringify(jobs.body)).not.toContain('Sample-Pass-123');
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: issued.id, action: { in: ['EINVOICE_QUEUED', 'IRN_GENERATED'] } } })).toBe(2);

      const cancelled = await act(admin, 'invoices', inv, 'cancel', { reason: 'Sample duplicate' });
      expect(cancelled.status).toBe(200);
      await until(async () => (await einvoiceStatus(issued.id)) === 'CANCELLED');
      expect((await fresh('invoices', issued.id)).irnCancelledAt).toBeTruthy();
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: issued.id, action: 'IRN_CANCELLED' } })).toBe(1);
    });

    it('an IRN older than the window is not cancelled; the invoice stays issued', async () => {
      await configure({});
      const order = await released();
      const issued = await issueInvoice((await api(billing).post('/dispatch/invoices', { orderId: order.id, invoiceType: 'GST_TAX', docDate: '2026-07-20', lines: [{ orderLineId: order.lines[0].id, qty: 1 }] })).body);
      await until(async () => (await einvoiceStatus(issued.id)) === 'GENERATED');
      await t.prisma.invoice.update({ where: { id: issued.id }, data: { irnAt: new Date(Date.now() - 25 * 3_600_000) } });
      const refused = await act(admin, 'invoices', await fresh('invoices', issued.id), 'cancel', { reason: 'Too late' });
      expect(refused.body.code).toBe('IRN_CANCEL_WINDOW_PASSED');
      expect((await fresh('invoices', issued.id)).status).toBe('AU');
    });

    it('a failing GSP never blocks approval: retries, then FAILED in the pending-IRN list; a permitted user retries', async () => {
      await configure({ provider: 'FAKE_FAIL' });
      const order = await released();
      const issued = await issueInvoice((await api(billing).post('/dispatch/invoices', { orderId: order.id, invoiceType: 'GST_TAX', docDate: '2026-07-20', lines: [{ orderLineId: order.lines[0].id, qty: 1 }] })).body);
      expect(issued.docNo).toBeTruthy();
      await until(async () => (await einvoiceStatus(issued.id)) === 'FAILED');
      const log = await t.prisma.einvoiceLog.findFirstOrThrow({ where: { invoiceId: issued.id } });
      expect(log).toMatchObject({ status: 'FAILED', attempts: 2, maxAttempts: 2 });
      expect(log.error).toMatch('FAKE_FAIL');
      // Still issued and usable; listed as pending IRN.
      const inv = await fresh('invoices', issued.id);
      expect(inv).toMatchObject({ status: 'AU', einvoiceStatus: 'FAILED', irn: null });
      const pending = await api(viewer).get('/dispatch/einvoice/pending');
      expect(pending.body.items.map((r: Doc) => r.id)).toContain(issued.id);
      // Retry: only with dis.einvoice.create, with the current rowVersion, when the job failed.
      expect((await api(viewer).post(`/dispatch/invoices/${issued.id}/einvoice/retry`, { rowVersion: inv.rowVersion })).status).toBe(403);
      await configure({ provider: 'FAKE' });
      expect((await api(billing).post(`/dispatch/invoices/${issued.id}/einvoice/retry`, { rowVersion: inv.rowVersion - 1 })).status).toBe(409);
      const retried = await api(billing).post(`/dispatch/invoices/${issued.id}/einvoice/retry`, { rowVersion: inv.rowVersion });
      expect(retried.status).toBe(200);
      await until(async () => (await einvoiceStatus(issued.id)) === 'GENERATED');
      expect((await api(billing).post(`/dispatch/invoices/${issued.id}/einvoice/retry`, { rowVersion: (await fresh('invoices', issued.id)).rowVersion })).body.code).toBe('INVALID_STATUS');
      expect((await api(viewer).get('/dispatch/einvoice/pending')).body.items.map((r: Doc) => r.id)).not.toContain(issued.id);
      expect(await t.prisma.einvoiceLog.count({ where: { invoiceId: issued.id } })).toBe(2);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: issued.id, action: { in: ['EINVOICE_FAILED', 'EINVOICE_RETRY'] } } })).toBe(2);
    });

    it('cancelling an invoice whose IRN failed needs no GSP call', async () => {
      await configure({ provider: 'FAKE_FAIL' });
      const order = await released();
      const issued = await issueInvoice((await api(billing).post('/dispatch/invoices', { orderId: order.id, invoiceType: 'GST_TAX', docDate: '2026-07-20', lines: [{ orderLineId: order.lines[0].id, qty: 1 }] })).body);
      await until(async () => (await einvoiceStatus(issued.id)) === 'FAILED');
      const c = await act(admin, 'invoices', await fresh('invoices', issued.id), 'cancel', { reason: 'Sample' });
      expect(c.body).toMatchObject({ status: 'CN', einvoiceStatus: 'NOT_REQUIRED' });
      expect(await t.prisma.einvoiceLog.count({ where: { invoiceId: issued.id } })).toBe(1);
    });

    it('a GSP that is off, or a buyer without GSTIN, needs no IRN', async () => {
      await setSettings({ gsp: { provider: 'FAKE', username: '', enabled: false } });
      const order = await released();
      const issued = await issueInvoice((await api(billing).post('/dispatch/invoices', { orderId: order.id, invoiceType: 'GST_TAX', docDate: '2026-07-20', lines: [{ orderLineId: order.lines[0].id, qty: 1 }] })).body);
      expect(issued.einvoiceStatus).toBe('NOT_REQUIRED');
      expect(await t.prisma.einvoiceLog.count({ where: { invoiceId: issued.id } })).toBe(0);
    });

    // ---------------------------------------------------------------- 4c-1: credit note e-invoice
    const noteStatus = async (id: string) => (await t.prisma.note.findUniqueOrThrow({ where: { id } })).einvoiceStatus;
    /** A credit note against an issued invoice, made by accounts and posted by another user (maker-checker). */
    const postedCreditNote = async (invoiceId: string): Promise<Doc> => {
      const head = await makeRole(t.prisma, co.id, ['acc.note.view', 'acc.note.approve', 'acc.note.cancel'], { name: `Notes head ${Date.now()}` });
      const checker = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [head], 'noteshead'))).accessToken;
      const src = await api(accounts).get(`/accounts/notes/sources/CREDIT/${invoiceId}`);
      expect(src.status).toBe(200);
      const d = await api(accounts).post('/accounts/notes', { kind: 'CREDIT', docDate: '2026-07-25', sourceId: invoiceId, noteReason: 'DISCOUNT', lines: [{ sourceLineId: src.body.lines[0].id, qty: 1, rate: 100 }] });
      expect(d.status).toBe(201);
      expect(d.body.einvoiceStatus).toBe('NOT_REQUIRED');
      const s = await api(accounts).post(`/accounts/notes/${d.body.id}/submit`, { rowVersion: d.body.rowVersion });
      expect(s.status).toBe(200);
      expect((await api(accounts).post(`/accounts/notes/${d.body.id}/approve`, { rowVersion: s.body.rowVersion })).status).toBe(403);
      const a = await api(checker).post(`/accounts/notes/${d.body.id}/approve`, { rowVersion: s.body.rowVersion });
      expect(a.status).toBe(200);
      expect(a.body.status).toBe('AU');
      return { ...a.body, checker };
    };

    it('a posted credit note of a registered customer gets its IRN as a CRN with the invoice; cancel cancels it (4c-1)', async () => {
      await configure({});
      const order = await released();
      const issued = await issueInvoice((await api(billing).post('/dispatch/invoices', { orderId: order.id, invoiceType: 'GST_TAX', docDate: '2026-07-20', lines: [{ orderLineId: order.lines[0].id, qty: 1 }] })).body);
      await until(async () => (await einvoiceStatus(issued.id)) === 'GENERATED');
      const note = await postedCreditNote(issued.id);
      expect(['PENDING', 'GENERATED']).toContain(note.einvoiceStatus);
      await until(async () => (await noteStatus(note.id)) === 'GENERATED');
      const n = (await api(accounts).get(`/accounts/notes/${note.id}`)).body;
      expect(n.irn).toMatch(/^[0-9a-f]{64}$/);
      expect(n.ackNo).toMatch(/^\d{15}$/);
      const jobs = await api(accounts).get(`/accounts/notes/${note.id}/einvoice`);
      expect(jobs.status).toBe(200);
      expect(jobs.body).toHaveLength(1);
      expect(jobs.body[0]).toMatchObject({ operation: 'GENERATE', provider: 'FAKE', status: 'SUCCESS', noteId: note.id, invoiceId: null });
      expect(jobs.body[0].request).toMatchObject({ DocDtls: { Typ: 'CRN', No: note.docNo }, RefDtls: { PrecDocDtls: [{ InvNo: issued.docNo }] }, BuyerDtls: { Gstin: '24AABCS9999K1Z1' }, SellerDtls: { Gstin: '24AAACS1234F1Z5' } });
      expect(jobs.body[0].request.EwbDtls).toBeUndefined();
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: note.id, entity: 'acc.note_einvoice', action: { in: ['EINVOICE_QUEUED', 'IRN_GENERATED'] } } })).toBe(2);
      // Nothing to retry once generated; the dispatch viewer has no right to the note's jobs; another company sees nothing.
      expect((await api(accounts).post(`/accounts/notes/${note.id}/einvoice/retry`, { rowVersion: n.rowVersion })).body.code).toBe('INVALID_STATUS');
      expect((await api(viewer).get(`/accounts/notes/${note.id}/einvoice`)).status).toBe(403);
      expect((await api(other.admin).get(`/accounts/notes/${note.id}/einvoice`)).status).toBe(404);
      expect((await api(other.admin).post(`/accounts/notes/${note.id}/einvoice/retry`, { rowVersion: n.rowVersion })).status).toBe(404);

      const c = await api(note.checker).post(`/accounts/notes/${note.id}/cancel`, { rowVersion: n.rowVersion, reason: 'Sample: raised in error' });
      expect(c.status).toBe(200);
      await until(async () => (await noteStatus(note.id)) === 'CANCELLED');
      expect(await t.prisma.einvoiceLog.count({ where: { noteId: note.id, operation: 'CANCEL', status: 'SUCCESS' } })).toBe(1);
    });

    it('a failing GSP leaves the credit note posted with FAILED; a permitted user retries with the current rowVersion (4c-1)', async () => {
      await configure({});
      const order = await released();
      const issued = await issueInvoice((await api(billing).post('/dispatch/invoices', { orderId: order.id, invoiceType: 'GST_TAX', docDate: '2026-07-20', lines: [{ orderLineId: order.lines[0].id, qty: 1 }] })).body);
      await until(async () => (await einvoiceStatus(issued.id)) === 'GENERATED');
      await configure({ provider: 'FAKE_FAIL' });
      const note = await postedCreditNote(issued.id);
      await until(async () => (await noteStatus(note.id)) === 'FAILED');
      const n = (await api(accounts).get(`/accounts/notes/${note.id}`)).body;
      expect(n).toMatchObject({ status: 'AU', einvoiceStatus: 'FAILED', irn: null });
      await configure({ provider: 'FAKE' });
      expect((await api(accounts).post(`/accounts/notes/${note.id}/einvoice/retry`, { rowVersion: n.rowVersion - 1 })).status).toBe(409);
      const r = await api(accounts).post(`/accounts/notes/${note.id}/einvoice/retry`, { rowVersion: n.rowVersion });
      expect(r.status).toBe(200);
      await until(async () => (await noteStatus(note.id)) === 'GENERATED');
      expect(await t.prisma.einvoiceLog.count({ where: { noteId: note.id } })).toBe(2);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: note.id, action: { in: ['EINVOICE_FAILED', 'EINVOICE_RETRY'] } } })).toBe(2);
    });
  });

  describe('Tenant isolation', () => {
    it('another company sees none of the challans, serials, jobs or pending IRNs', async () => {
      const order = await released();
      const ch = (await api(billing).post(`/dispatch/challans/from-order/${order.id}`)).body;
      await api(billing).put(`/dispatch/challans/${ch.id}/serials`, { rowVersion: ch.rowVersion, lines: [{ lineId: ch.lines[0].id, serials: ['SN-ISO-1'] }] });
      const o = api(other.admin);
      expect((await o.get(`/dispatch/challans/${ch.id}`)).status).toBe(404);
      expect((await o.put(`/dispatch/challans/${ch.id}/serials`, { rowVersion: 1, lines: [{ lineId: ch.lines[0].id, serials: ['X'] }] })).status).toBe(404);
      expect((await o.post(`/dispatch/challans/${ch.id}/invoice`)).status).toBe(404);
      expect((await o.post(`/dispatch/challans/from-order/${order.id}`)).status).toBe(404);
      expect((await o.get('/dispatch/challans')).body.total).toBe(0);
      expect((await o.get('/dispatch/serials?q=SN-ISO')).body.total).toBe(0);
      expect((await o.get('/dispatch/einvoice/pending')).body.total).toBe(0);
      const inv = await t.prisma.invoice.findFirstOrThrow({ where: { tenantId: co.id } });
      expect((await o.get(`/dispatch/invoices/${inv.id}/einvoice`)).status).toBe(404);
      expect((await o.post(`/dispatch/invoices/${inv.id}/einvoice/retry`, { rowVersion: inv.rowVersion })).status).toBe(404);
      expect((await o.get('/settings/gsp-credentials')).body.hasPassword).toBe(false);
      // The same serial in the other company is its own.
      expect(await t.prisma.dispatchSerial.count({ where: { tenantId: other.co.id } })).toBe(0);
    });
  });
});
