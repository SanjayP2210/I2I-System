import { allowDispatchWithoutStock, bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 5 slice 5a: warranty from the dispatch serial register and Service Request. Warranty starts on invoice.issued
 * (item months or the company default) and when serials are added to an issued invoice; the Warranty Register (branch
 * scope, filters, export) and the company-wide serial lookup; service requests with SR numbering, warranty on the
 * request date, charges, Approval Rules on the estimated charges, maker-checker, visits while assigned, close; stale
 * rowVersion, branch and year scope, permissions and tenant isolation. Sample data only.
 */
describe('Warranty and Service Request (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let admin2: string;
  let approver: string;
  let control: string;
  let releaser: string;
  let accounts: string;
  let billing: string;
  let service: string;
  let serviceUserId: string;
  let stores: string;
  let local: string;
  let other: string;
  let pump: string;
  let valve: string;
  let invoice: Doc;
  let pumpSerialId: string;

  const H = (token: string, branch = 'HO', fy = '2627') => ({ ...bearer(token), 'X-Branch': branch, 'X-FY': fy });
  const api = (token: string, branch?: string, fy?: string) => ({
    get: (p: string) => t.http().get(`/api/v1${p}`).set(H(token, branch, fy)),
    post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H(token, branch, fy)).send(b),
    put: (p: string, b: object) => t.http().put(`/api/v1${p}`).set(H(token, branch, fy)).send(b),
  });
  type Doc = { id: string; rowVersion: number; [k: string]: any };

  /** An order authorised, cleared, paid and released for invoicing (as in invoices.e2e-spec). */
  const released = async () => {
    const o = await api(admin).post('/orders', {
      docDate: '2026-07-01', deliveryDate: '2026-09-15', partyId: local, poNo: 'PO-SER-1', poDate: '2026-06-28', orderType: 'PR_STD',
      lines: [{ itemId: pump, qty: 2, listRate: 1000 }, { itemId: valve, qty: 4, listRate: 250 }],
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
  const invAct = (token: string, d: Doc, action: string) => api(token).post(`/dispatch/invoices/${d.id}/${action}`, { rowVersion: d.rowVersion });

  const SR = '/service/requests';
  const srBody = (over: Record<string, unknown> = {}) => ({
    docDate: '2026-08-01', partyId: local, serialId: pumpSerialId, serviceType: 'CHARGEABLE', serviceNature: 'BREAKDOWN', complaint: 'Sample pump makes noise',
    complaintBy: 'Sample Plant Head', complaintMobile: '9000000001', serviceById: serviceUserId, perDayCharges: 1500, travelCharges: 300,
    visits: [{ fromDate: '2026-08-03', toDate: '2026-08-04', remarks: 'First visit' }], ...over,
  });
  const srAct = (token: string, d: Doc, action: string, body: Record<string, unknown> = {}, branch?: string) => api(token, branch).post(`${SR}/${d.id}/${action}`, { rowVersion: d.rowVersion, ...body });
  /** Saved by the Service user, submitted, approved by the approver: Assigned. */
  const assigned = async (over: Record<string, unknown> = {}) => {
    const d = await api(service).post(SR, srBody(over));
    expect(d.status).toBe(201);
    const s = (await srAct(service, d.body, 'submit')).body;
    const a = await srAct(approver, s, 'approve');
    expect(a.body.status).toBe('AS');
    return a.body as Doc;
  };

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Service Co');
    const gujarat = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '24' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId: gujarat, gstin: '24AAACS1234F1Z5' } });
    const wk = await t.prisma.branch.create({ data: { tenantId: co.id, code: 'WK', name: 'Sample Works', stateId: gujarat, gstin: '24AAACS1234F1Z5' } });
    await t.prisma.userBranch.create({ data: { tenantId: co.id, userId: co.admin.id, branchId: wk.id } });
    await t.prisma.financialYear.create({ data: { tenantId: co.id, code: '2526', startDate: new Date('2025-04-01'), endDate: new Date('2026-03-31'), isCurrent: false } });
    await allowDispatchWithoutStock(t.prisma, co.id);
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    admin2 = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.adminRoleId], 'admintwo'))).accessToken;

    local = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-SER', name: 'Sample Service Buyer', type: 'CUSTOMER', stateId: gujarat } })).id;
    other = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-OTH', name: 'Sample Other Buyer', type: 'CUSTOMER', stateId: gujarat } })).id;
    const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
    const hsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '84137010', description: 'Sample pumps', taxId: tax18.id } });
    await t.prisma.hsnRate.create({ data: { tenantId: co.id, hsnId: hsn.id, taxId: tax18.id, effectiveFrom: new Date('2025-01-01') } });
    // The pump names its own 18 months; the valve takes the company default (12).
    pump = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'SER-PUMP', name: 'Sample Service Pump', uomId: co.uomId, hsnId: hsn.id, salesRate: 1000, purchaseRate: 600, warrantyMonths: 18 } })).id;
    valve = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'SER-VALVE', name: 'Sample Service Valve', uomId: co.uomId, hsnId: hsn.id, salesRate: 250, purchaseRate: 100 } })).id;

    const head = await makeRole(t.prisma, co.id, ['ord.order.view', 'ord.order.approve', 'dis.invoice.view', 'dis.invoice.approve', 'ser.service_request.view', 'ser.service_request.approve'], { name: 'Approver' });
    approver = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [head], 'approver'))).accessToken;
    control = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.order_control], 'control'))).accessToken;
    const rel = await makeRole(t.prisma, co.id, ['ord.order.view', 'ord.invoice_clearance.view', 'ord.invoice_clearance.approve'], { name: 'Clearance release' });
    releaser = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [rel], 'releaser'))).accessToken;
    accounts = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.accounts], 'accounts'))).accessToken;
    billing = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.billing], 'billing'))).accessToken;
    const svcUser = await makeUser(t.prisma, co.id, [co.roles.service], 'service', [co.branchId]);
    serviceUserId = svcUser.id;
    service = (await signIn(t, co.code, svcUser)).accessToken;
    stores = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.stores], 'stores'))).accessToken;

    // One invoice: pump serials recorded on the draft, the invoice issued, a valve serial added after the issue.
    const order = await released();
    const draft = await api(billing).post('/dispatch/invoices', {
      orderId: order.id, invoiceType: 'GST_TAX', docDate: '2026-07-20', transporterName: 'Sample Roadways', vehicleNo: 'GJ01AB1234', lrNo: 'LR-1',
      lines: order.lines.map((l) => ({ orderLineId: l.id, qty: Number(l.qty) })),
    });
    expect(draft.status).toBe(201);
    const pumpLine = draft.body.lines.find((l: Doc) => l.itemId === pump);
    const withSerials = await api(billing).put(`/dispatch/invoices/${draft.body.id}/serials`, { rowVersion: draft.body.rowVersion, lines: [{ lineId: pumpLine.id, serials: ['spx-1001', 'SPX-1002'] }] });
    expect(withSerials.status).toBe(200);
    const s = (await invAct(billing, withSerials.body, 'submit')).body;
    invoice = (await invAct(approver, s, 'approve')).body;
    expect(invoice.status).toBe('AU');
    pumpSerialId = (await t.prisma.dispatchSerial.findFirstOrThrow({ where: { tenantId: co.id, serialNo: 'SPX-1001' } })).id;
  });
  afterAll(() => t.close());

  describe('warranty', () => {
    it('invoice.issued starts the warranty from the invoice date for the item\'s months, audited', async () => {
      const s = await t.prisma.dispatchSerial.findMany({ where: { tenantId: co.id, itemId: pump }, orderBy: { serialNo: 'asc' } });
      expect(s.map((x) => [x.serialNo, x.warrantyStart?.toISOString().slice(0, 10), x.warrantyEnd?.toISOString().slice(0, 10)])).toEqual([
        ['SPX-1001', '2026-07-20', '2028-01-19'], ['SPX-1002', '2026-07-20', '2028-01-19'],
      ]);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: invoice.id, action: 'WARRANTY_STARTED' } })).toBe(1);
    });

    it('serials added to an issued invoice take the company default at once', async () => {
      const inv = (await api(billing).get(`/dispatch/invoices/${invoice.id}`)).body;
      const valveLine = inv.lines.find((l: Doc) => l.itemId === valve);
      expect((await api(billing).put(`/dispatch/invoices/${inv.id}/serials`, { rowVersion: inv.rowVersion, lines: [{ lineId: valveLine.id, serials: ['VLV-7'] }] })).status).toBe(200);
      const v = await t.prisma.dispatchSerial.findFirstOrThrow({ where: { tenantId: co.id, serialNo: 'VLV-7' } });
      expect([v.warrantyStart?.toISOString().slice(0, 10), v.warrantyEnd?.toISOString().slice(0, 10)]).toEqual(['2026-07-20', '2027-07-19']);
    });

    it('Warranty Register: the branch\'s sold machines, filtered by warranty on a date, exported; another branch sees none', async () => {
      const all = await api(service).get('/service/warranty');
      expect(all.status).toBe(200);
      expect(all.body.items.map((r: Doc) => r.serialNo).sort()).toEqual(['SPX-1001', 'SPX-1002', 'VLV-7']);
      expect(all.body.items[0]).toMatchObject({ party: { name: 'Sample Service Buyer' }, invoice: { id: invoice.id }, warranty: expect.any(String) });
      const out = await api(service).get('/service/warranty?warranty=OUT_OF_WARRANTY&on=2027-08-01');
      expect(out.body.items.map((r: Doc) => r.serialNo)).toEqual(['VLV-7']);
      const inside = await api(service).get('/service/warranty?warranty=IN_WARRANTY&on=2027-08-01&q=spx');
      expect(inside.body.total).toBe(2);
      expect((await api(service).get('/service/warranty/export?warranty=IN_WARRANTY&on=2027-08-01')).status).toBe(200);
      expect((await api(admin, 'WK').get('/service/warranty')).body.total).toBe(0);
    });

    it('the serial lookup finds the machine across the company, with its warranty on the date', async () => {
      const r = await api(admin, 'WK').get(`${SR}/serial-lookup?serialNo=spx-1001&on=2026-08-01`);
      expect(r.status).toBe(200);
      expect(r.body.items).toEqual([expect.objectContaining({ id: pumpSerialId, serialNo: 'SPX-1001', warranty: 'IN_WARRANTY', item: expect.objectContaining({ id: pump }), history: [] })]);
      expect((await api(service).get(`${SR}/serial-lookup?serialNo=NOPE-1`)).body.items).toEqual([]);
    });

    it('permissions: the register and service requests need the ser keys; Sales reads the register', async () => {
      expect((await api(stores).get('/service/warranty')).status).toBe(403);
      expect((await api(stores).get(SR)).status).toBe(403);
      const sales = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.sales], 'sales'))).accessToken;
      expect((await api(sales).get('/service/warranty')).status).toBe(200);
      expect((await api(sales).post(SR, srBody())).status).toBe(403);
    });
  });

  describe('service request', () => {
    it('saved from the serial: SR number, product, invoice and warranty on the date; estimated charges; audited', async () => {
      const r = await api(service).post(SR, srBody());
      expect(r.status).toBe(201);
      expect(r.body.docNo).toMatch(/\/SR\/\d{5}\/2627$/);
      expect(r.body).toMatchObject({
        status: 'DR', itemId: pump, invoiceId: invoice.id, warrantyStatus: 'IN_WARRANTY', serviceByName: 'Sample service', estimatedCharges: '3300',
        serial: { serialNo: 'SPX-1001' }, visits: [expect.objectContaining({ seq: 1, status: 'ASSIGNED' })],
      });
      expect(await t.prisma.auditLog.count({ where: { entityId: r.body.id, action: 'CREATE' } })).toBe(1);
      expect((await api(service).get(`${SR}?warranty=IN_WARRANTY&q=noise`)).body.items.map((x: Doc) => x.id)).toContain(r.body.id);
      expect((await api(service).get(`${SR}/export`)).status).toBe(200);
    });

    it('numbers run without gaps: a refused save takes no number', async () => {
      const a = (await api(service).post(SR, srBody())).body;
      expect((await api(service).post(SR, srBody({ serviceType: 'NON_CHARGEABLE' }))).status).toBe(400);
      const b = (await api(service).post(SR, srBody())).body;
      const n = (x: string) => Number(/SR\/(\d{5})\//.exec(x)![1]);
      expect(n(b.docNo)).toBe(n(a.docNo) + 1);
    });

    it('refuses: charges on a non-chargeable request, another customer\'s serial, no product, an engineer of another branch, bad visits', async () => {
      const no = await api(service).post(SR, srBody({ serviceType: 'NON_CHARGEABLE' }));
      expect(no.body.code).toBe('CHARGES_INVALID');
      expect((await api(service).post(SR, srBody({ partyId: other }))).body.code).toBe('SERIAL_OTHER_PARTY');
      expect((await api(service).post(SR, srBody({ serialId: null }))).body.code).toBe('PRODUCT_REQUIRED');
      const away = await makeUser(t.prisma, co.id, [co.roles.service], 'away', [(await t.prisma.branch.findFirstOrThrow({ where: { tenantId: co.id, code: 'WK' } })).id]);
      expect((await api(service).post(SR, srBody({ serviceById: away.id }))).body.code).toBe('USER_INVALID');
      expect((await api(service).post(SR, srBody({ visits: [{ fromDate: '2026-07-30', toDate: '2026-08-02' }] }))).body.code).toBe('VISIT_INVALID');
      const free = await api(service).post(SR, srBody({ serviceType: 'NON_CHARGEABLE', perDayCharges: 0, travelCharges: 0, serialId: null, itemId: valve }));
      expect(free.body).toMatchObject({ warrantyStatus: 'UNKNOWN', estimatedCharges: '0' });
    });

    it('maker-checker: the entry user cannot approve or reject; another approves it to Assigned', async () => {
      const admSaved = (await api(admin).post(SR, srBody())).body;
      const s = (await srAct(admin, admSaved, 'submit')).body;
      expect((await srAct(admin, s, 'approve')).status).toBe(403);
      expect((await srAct(admin, s, 'reject', { reason: 'Mine' })).status).toBe(403);
      expect(await t.prisma.auditLog.count({ where: { entityId: s.id, action: { in: ['APPROVE_REFUSED', 'REJECT_REFUSED'] } } })).toBe(2);
      expect((await srAct(admin2, s, 'reject')).body.code).toBe('REASON_REQUIRED');
      const a = (await srAct(admin2, s, 'approve')).body;
      expect(a).toMatchObject({ status: 'AS', authByName: 'Sample admintwo' });
    });

    it('approval goes through the Approval Rules on the estimated charges: only the band\'s role approves', async () => {
      const small = await makeRole(t.prisma, co.id, ['ser.service_request.view', 'ser.service_request.approve'], { name: 'Service small' });
      const big = await makeRole(t.prisma, co.id, ['ser.service_request.view', 'ser.service_request.approve'], { name: 'Service big' });
      const rules = await Promise.all([
        t.prisma.approvalRule.create({ data: { tenantId: co.id, docType: 'ser.service_request', step: 1, minAmount: 0, maxAmount: 1000, roleId: small } }),
        t.prisma.approvalRule.create({ data: { tenantId: co.id, docType: 'ser.service_request', step: 1, minAmount: 1000.01, roleId: big } }),
      ]);
      const smallUser = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [small], 'small'))).accessToken;
      const bigUser = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [big], 'big'))).accessToken;
      const d = (await api(service).post(SR, srBody())).body; // 3300 estimated
      const s = (await srAct(service, d, 'submit')).body;
      expect(s.waitingFor).toBe('Service big');
      expect((await srAct(smallUser, s, 'approve')).status).toBe(403);
      expect((await srAct(bigUser, s, 'approve')).body.status).toBe('AS');
      for (const r of rules) await t.prisma.approvalRule.delete({ where: { id: r.id } });
    });

    it('visits while assigned; close needs every visit done and closing remarks; closed is final', async () => {
      const a = await assigned();
      expect((await api(service).put(`${SR}/${a.id}`, { ...srBody(), rowVersion: a.rowVersion })).body.code).toBe('INVALID_STATUS');
      const early = await srAct(service, a, 'close', { closingRemarks: 'Done', closedOn: new Date().toISOString().slice(0, 10) });
      expect(early.body.code).toBe('CLOSE_REFUSED');
      const v = await api(service).put(`${SR}/${a.id}/visits`, { rowVersion: a.rowVersion, visits: [
        { fromDate: '2026-08-03', toDate: '2026-08-04', remarks: 'Bearing changed', status: 'DONE' }, { fromDate: '2026-08-10', toDate: '2026-08-10', status: 'DONE' },
      ] });
      expect(v.status).toBe(200);
      expect(v.body.actualCharges).toBe(4800); // 1500 x 3 days + 300 travel
      expect((await srAct(service, v.body, 'close', { closingRemarks: ' ', closedOn: '2026-08-11' })).status).toBe(400);
      const c = await srAct(service, v.body, 'close', { closingRemarks: 'Pump runs quietly', closedOn: new Date().toISOString().slice(0, 10) });
      expect(c.body).toMatchObject({ status: 'CL', closingRemarks: 'Pump runs quietly', closedByName: 'Sample service' });
      expect((await srAct(admin2, c.body, 'cancel', { reason: 'Late' })).body.code).toBe('INVALID_STATUS'); // cancel is a control action the Service role lacks
      expect(await t.prisma.auditLog.count({ where: { entityId: a.id, action: 'STATUS_REFUSED' } })).toBeGreaterThanOrEqual(2);
      // The machine's history shows the request.
      const look = (await api(service).get(`${SR}/serial-lookup?serialNo=SPX-1001`)).body.items[0];
      expect(look.history.map((h: Doc) => h.id)).toContain(a.id);
    });

    it('stale rowVersion gets 409 on save, action, visits and close', async () => {
      const d = (await api(service).post(SR, srBody())).body;
      const saved = (await api(service).put(`${SR}/${d.id}`, { ...srBody({ complaint: 'Sample pump leaks' }), rowVersion: d.rowVersion })).body;
      expect(saved.complaint).toBe('Sample pump leaks');
      expect((await api(service).put(`${SR}/${d.id}`, { ...srBody(), rowVersion: d.rowVersion })).status).toBe(409);
      expect((await srAct(service, d, 'submit')).status).toBe(409);
      const a = await assigned({ visits: [] }); // no open visits, so only the version stops the close
      expect((await api(service).put(`${SR}/${a.id}/visits`, { rowVersion: a.rowVersion - 1, visits: [] })).status).toBe(409);
      expect((await srAct(service, { ...a, rowVersion: a.rowVersion - 1 }, 'close', { closingRemarks: 'x', closedOn: '2026-08-05' })).status).toBe(409);
    });

    it('branch and year scope: another branch or year neither lists nor reads it', async () => {
      const d = (await api(admin).post(SR, srBody())).body;
      expect((await api(admin, 'WK').get(`${SR}/${d.id}`)).status).toBe(404);
      expect((await api(admin, 'WK').get(SR)).body.items.map((x: Doc) => x.id)).not.toContain(d.id);
      expect((await api(admin, 'HO', '2526').get(`${SR}/${d.id}`)).status).toBe(404);
      expect((await srAct(admin2, d, 'cancel', { reason: 'Wrong branch' }, 'WK')).status).toBe(404);
    });

    it('tenant isolation: another company cannot read, act on or look up this company\'s requests and machines', async () => {
      const b = await makeTenant(t.prisma, 'Other Service Co');
      const bAdmin = (await signIn(t, b.code, b.admin)).accessToken;
      const d = (await api(admin).post(SR, srBody())).body;
      expect((await api(bAdmin).get(`${SR}/${d.id}`)).status).toBe(404);
      expect((await api(bAdmin).post(`${SR}/${d.id}/cancel`, { rowVersion: d.rowVersion, reason: 'x' })).status).toBe(404);
      expect((await api(bAdmin).get(SR)).body.total).toBe(0);
      expect((await api(bAdmin).get('/service/warranty')).body.total).toBe(0);
      expect((await api(bAdmin).get(`${SR}/serial-lookup?serialNo=SPX-1001`)).body.items).toEqual([]);
      // Company B cannot name company A's serial, customer or engineer.
      const bad = await api(bAdmin).post(SR, srBody());
      expect([400, 404]).toContain(bad.status);
    });
  });
});
