import { EventEmitter2 } from '@nestjs/event-emitter';
import { ORDER_CONFIRMED, OrderConfirmedEvent } from '../src/orders/orders.service';
import { StockService } from '../src/orders/stock.service';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 2b: Order Entry, Order Clearance (gate 1) and Order Stock Block. Numbering with the branch code, GST rate of
 * the order date, totals and tax panel, approved masters only, hidden cost price, maker-checker through
 * ApprovalService, status transitions with reasons (refusals logged), revisions, stale rowVersion, the
 * quotation.accepted hand-off, the clearance gate and order.confirmed, stock blocks released on hold, split, tenant
 * isolation, branch scope and Sales scope. Sample data only.
 */
describe('Orders (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let approver: string;
  let control: string;
  let gujarat: string;
  let party: string;
  let item: string;
  let item2: string;
  let term30: string;
  let stock: StockService;

  const H = (token: string, branch = 'HO') => ({ ...bearer(token), 'X-Branch': branch, 'X-FY': '2627' });
  const api = (token: string, branch?: string) => ({
    get: (p: string) => t.http().get(`/api/v1${p}`).set(H(token, branch)),
    post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H(token, branch)).send(b),
    put: (p: string, b: object) => t.http().put(`/api/v1${p}`).set(H(token, branch)).send(b),
  });
  const order = (over: Record<string, unknown> = {}) => ({
    docDate: '2026-07-01', deliveryDate: '2026-08-15', partyId: party, poNo: 'PO-SAMPLE-1', poDate: '2026-06-28', orderType: 'PR_STD',
    paymentTermId: term30, terms: [{ term: 'Delivery', text: 'Six weeks' }, { term: 'Warranty', text: 'Twelve months' }],
    lines: [{ itemId: item, qty: 2, discPct: 10 }, { itemId: item2, qty: 4 }], ...over,
  });
  type Doc = { id: string; rowVersion: number; [k: string]: any };
  const newOrder = async (token = admin, over: Record<string, unknown> = {}): Promise<Doc> => {
    const res = await api(token).post('/orders', order(over));
    expect(res.status).toBe(201);
    return res.body;
  };
  const act = (token: string, o: Doc, action: string, body: Record<string, unknown> = {}) => api(token).post(`/orders/${o.id}/${action}`, { rowVersion: o.rowVersion, ...body });
  const approved = async (over: Record<string, unknown> = {}) => (await act(approver, await newOrder(admin, over), 'approve')).body as Doc;
  const clearance = (o: Doc, over: Record<string, unknown> = {}) => ({ paymentTermsConfirmed: true, advanceReceived: Number(o.advanceAmount), confirmedAmount: Number(o.grandTotal), ...over });
  /** Every item has `qty` on hand: the one-item check (blocking) and the many-item read (the order page, 6f). */
  const stockOnHand = (qty: number) => {
    jest.spyOn(stock, 'onHand').mockResolvedValue(qty);
    jest.spyOn(stock, 'onHandMany').mockImplementation(async (_t, _b, ids) => new Map(ids.map((id) => [id, qty])));
  };

  beforeAll(async () => {
    t = await createTestApp();
    stock = t.app.get(StockService);
    co = await makeTenant(t.prisma, 'Orders Co');
    const states = await t.prisma.state.findMany({ where: { tenantId: co.id, gstStateCode: { in: ['24', '27'] } } });
    gujarat = states.find((s) => s.gstStateCode === '24')!.id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId: gujarat } });
    const wk = await t.prisma.branch.create({ data: { tenantId: co.id, code: 'WK', name: 'Sample Works', stateId: gujarat } });
    await t.prisma.userBranch.create({ data: { tenantId: co.id, userId: co.admin.id, branchId: wk.id } });
    admin = (await signIn(t, co.code, co.admin)).accessToken;

    party = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-ORD', name: 'Sample Order Buyer', type: 'CUSTOMER', stateId: gujarat } })).id;
    term30 = (await t.prisma.paymentTerm.create({ data: { tenantId: co.id, code: 'ADV30', name: '30% advance, balance in 45 days', advancePct: 30, balancePct: 70, trigger: 'INVOICE', days: 45 } })).id;
    const tax5 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 5 } });
    const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
    const hsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '84137011', description: 'Sample pumps', taxId: tax18.id } });
    await t.prisma.hsnRate.createMany({ data: [
      { tenantId: co.id, hsnId: hsn.id, taxId: tax5.id, effectiveFrom: new Date('2025-01-01') },
      { tenantId: co.id, hsnId: hsn.id, taxId: tax18.id, effectiveFrom: new Date('2026-06-01') },
    ] });
    item = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'OPM-1', name: 'Sample Pump 2 HP', uomId: co.uomId, hsnId: hsn.id, salesRate: 1000, purchaseRate: 600 } })).id;
    item2 = (await t.prisma.item.create({ data: { tenantId: co.id, code: 'OPM-2', name: 'Sample Valve', uomId: co.uomId, hsnId: hsn.id, salesRate: 250, purchaseRate: 100 } })).id;

    const role = await makeRole(t.prisma, co.id, ['ord.order.view', 'ord.order.approve', 'sal.quotation.view', 'sal.quotation.approve'], { name: 'Order Head' });
    approver = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [role], 'approver'))).accessToken;
    control = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.order_control], 'control'))).accessToken;
  });
  afterAll(() => t.close());
  afterEach(() => jest.restoreAllMocks());

  describe('order entry', () => {
    it('is numbered OP with the branch code, booked at once, with the GST rate of its date, totals, tax panel and payment-term advance', async () => {
      const o = await newOrder();
      expect(o).toMatchObject({ docNo: `${co.code}/HO/OP/00001/2627`, status: 'B', draft: false, revision: 0, intraState: true, poNo: 'PO-SAMPLE-1', orderType: 'PR_STD' });
      // 2 x 900 + 4 x 250 = 2800 taxable at 18% (in force from 1 June 2026) = 504 tax
      expect(o).toMatchObject({ taxableTotal: '2800', taxTotal: '504', grandTotal: '3304', totalQty: '6', advancePct: '30', advanceAmount: '991.2', creditDays: 45 });
      expect(o.lines.map((l: { gstRate: string }) => l.gstRate)).toEqual(['18', '18']);
      expect(o.taxPanel).toEqual([{ title: 'CGST', rate: 9, amount: 252 }, { title: 'SGST', rate: 9, amount: 252 }]);
      expect(o.terms).toEqual([{ term: 'Delivery', text: 'Six weeks' }, { term: 'Warranty', text: 'Twelve months' }]);
      const early = await newOrder(admin, { docDate: '2026-05-01', poDate: '2026-04-30', deliveryDate: '2026-05-30' });
      expect(early.lines[0].gstRate).toBe('5');
      expect(early.docNo).toBe(`${co.code}/HO/OP/00002/2627`);
      expect(await t.prisma.auditLog.count({ where: { entityId: o.id, action: 'CREATE' } })).toBe(1);
    });

    it('needs the PO, the delivery date, a known order type and term; only approved customers and items', async () => {
      for (const bad of [{ poNo: undefined }, { poDate: undefined }, { deliveryDate: undefined }, { orderType: 'NOPE' }, { terms: [{ term: 'Excise duty', text: 'x' }] }]) {
        expect((await api(admin).post('/orders', order(bad))).status).toBe(400);
      }
      expect((await api(admin).post('/orders', order({ deliveryDate: '2026-06-01' }))).body.code).toBe('DELIVERY_BEFORE_DATE');
      const pending = await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-PEND', name: 'Sample Pending Buyer', type: 'CUSTOMER', stateId: gujarat, approvalStatus: 'SUBMITTED' } });
      expect((await api(admin).post('/orders', order({ partyId: pending.id }))).body.code).toBe('MASTER_NOT_APPROVED');
      const vendor = await t.prisma.party.create({ data: { tenantId: co.id, code: 'V-ORD', name: 'Sample Vendor', type: 'VENDOR', stateId: gujarat } });
      expect((await api(admin).post('/orders', order({ partyId: vendor.id }))).body.code).toBe('PARTY_NOT_CUSTOMER');
    });

    it('hides the cost price and margin from a role that hides them', async () => {
      const role = await makeRole(t.prisma, co.id, ['ord.order.view', 'ord.order.create'], { hidden: ['cost_price', 'margin'] });
      const token = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [role], 'booker'))).accessToken;
      const res = await api(token).post('/orders', order({ lines: [{ itemId: item, qty: 1, costPrice: 1 }] }));
      expect(res.status).toBe(201);
      expect(res.body.lines[0]).not.toHaveProperty('costPrice');
      expect(res.body.lines[0]).not.toHaveProperty('margin');
      expect((await api(admin).get(`/orders/${res.body.id}`)).body.lines[0]).toMatchObject({ costPrice: '600', margin: 400 });
    });

    it('01 #38: the seeded Support role books and edits orders, Sales only views them, and approval needs another user', async () => {
      const booked = await newOrder(control);
      const edited = await api(control).put(`/orders/${booked.id}`, { ...order({ notes: 'by support' }), rowVersion: booked.rowVersion });
      expect(edited.status).toBe(200);
      expect((await act(control, edited.body, 'approve')).status).toBe(403);
      expect((await act(approver, edited.body, 'approve')).body.status).toBe('A');
      const salesUser = await makeUser(t.prisma, co.id, [co.roles.sales], 'viewonly');
      const sales = (await signIn(t, co.code, salesUser)).accessToken;
      await t.prisma.party.update({ where: { id: party }, data: { marketingUserId: salesUser.id } });
      try {
        expect((await api(sales).get(`/orders/${booked.id}`)).status).toBe(200);
        expect((await api(sales).post('/orders', order())).status).toBe(403);
        const fresh = await newOrder(control);
        expect((await api(sales).put(`/orders/${fresh.id}`, { ...order(), rowVersion: fresh.rowVersion })).status).toBe(403);
      } finally {
        await t.prisma.party.update({ where: { id: party }, data: { marketingUserId: null } });
      }
    });

    it('maker-checker: the maker cannot approve; another user approves within their limit; My work lists it for the approver', async () => {
      const o = await newOrder();
      const mine = await act(admin, o, 'approve');
      expect([mine.status, mine.body.code]).toEqual([403, 'MAKER_CHECKER']);
      const items = (await t.http().get('/api/v1/my-work').set(bearer(approver))).body.groups.find((g: { type: string }) => g.type === 'ord.order')?.items ?? [];
      expect(items.map((i: { id: string }) => i.id)).toContain(o.id);
      const low = await makeRole(t.prisma, co.id, ['ord.order.view', 'ord.order.approve'], { limits: { 'ord.order.approve': 1000 } });
      const lowTok = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [low], 'lowlimit'))).accessToken;
      expect((await act(lowTok, o, 'approve')).status).toBe(403);
      const ok = await act(approver, o, 'approve');
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ status: 'A', authByName: 'Sample approver' });
      expect(await t.prisma.auditLog.count({ where: { entityId: o.id, action: 'AUTHORISE' } })).toBe(1);
    });

    it('status changes follow the allowed transitions; hold and cancel need a reason; a refused change is logged', async () => {
      let o = await approved();
      expect((await act(admin, o, 'hold')).body.code).toBe('REASON_REQUIRED');
      o = (await act(admin, o, 'hold', { reason: 'Customer asked to wait' })).body;
      expect(o).toMatchObject({ status: 'H', reason: 'Customer asked to wait' });
      const plan = await act(admin, o, 'approve');
      expect(plan.body.code).toBe('INVALID_STATUS'); // authorised before the hold: release, not approve
      o = (await act(admin, o, 'release')).body;
      expect(o.status).toBe('A');
      expect((await act(admin, o, 'finish')).body.code).toBe('INVALID_STATUS'); // A to F is not allowed
      expect((await act(admin, o, 'cancel')).body.code).toBe('REASON_REQUIRED');
      o = (await act(admin, o, 'cancel', { reason: 'Order withdrawn' })).body;
      expect(o.status).toBe('X');
      expect((await act(approver, o, 'approve')).body.code).toBe('INVALID_STATUS');
      const changes = await t.prisma.auditLog.findMany({ where: { entityId: o.id, action: { in: ['HOLD', 'RELEASE', 'CANCEL', 'STATUS_REFUSED'] } }, orderBy: { createdAt: 'asc' } });
      expect(changes.map((a) => a.action)).toEqual(['HOLD', 'STATUS_REFUSED', 'RELEASE', 'STATUS_REFUSED', 'CANCEL', 'STATUS_REFUSED']);
      expect(changes[0]).toMatchObject({ before: { status: 'A' }, after: { status: 'H' }, reason: 'Customer asked to wait' });
    });

    it('a change to a booked order is a new revision waiting for approval again; an authorised order cannot be changed', async () => {
      const o = await newOrder();
      const r = await api(admin).put(`/orders/${o.id}`, { ...order({ lines: [{ itemId: item, qty: 5 }] }), rowVersion: o.rowVersion });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ docNo: o.docNo, revision: 1, status: 'B', grandTotal: '5900' });
      expect(r.body.revisions).toEqual([expect.objectContaining({ revision: 0, status: 'B', grandTotal: 3304 })]);
      const a = (await act(approver, r.body, 'approve')).body;
      const refused = await api(admin).put(`/orders/${o.id}`, { ...order(), rowVersion: a.rowVersion });
      expect(refused.body.code).toBe('INVALID_STATUS');
    });

    it('a stale rowVersion gets 409 on save, status change, clearance and split, and changes nothing', async () => {
      const o = await newOrder();
      const fresh = (await api(admin).put(`/orders/${o.id}`, { ...order({ notes: 'first' }), rowVersion: o.rowVersion })).body;
      expect((await api(admin).put(`/orders/${o.id}`, { ...order({ notes: 'stale' }), rowVersion: o.rowVersion })).status).toBe(409);
      expect((await act(approver, o, 'approve')).status).toBe(409);
      const a = (await act(approver, fresh, 'approve')).body;
      expect((await act(control, fresh, 'clear', clearance(a))).status).toBe(409);
      expect((await act(admin, fresh, 'split', { lines: [{ lineId: a.lines[0].id, qty: 1 }] })).status).toBe(409);
      expect((await api(admin).get(`/orders/${o.id}`)).body).toMatchObject({ notes: 'first', status: 'A', clearedAt: null });
    });
  });

  describe('quotation hand-off', () => {
    it('an accepted quotation becomes a draft order, booked once the PO is entered, then approved', async () => {
      const q = (await api(admin).post('/sales/quotations', { docDate: '2026-07-01', partyId: party, paymentTermId: term30, terms: [{ term: 'payment terms', text: '30% advance' }], lines: [{ itemId: item, qty: 3, deliveryDays: 20 }] })).body;
      const sb = (await api(admin).post(`/sales/quotations/${q.id}/submit`, { rowVersion: q.rowVersion })).body;
      const au = (await api(approver).post(`/sales/quotations/${q.id}/approve`, { rowVersion: sb.rowVersion })).body;
      expect((await api(admin).post(`/sales/quotations/${q.id}/accept`, { rowVersion: au.rowVersion })).status).toBe(200);

      const row = await t.prisma.order.findFirstOrThrow({ where: { quotationId: q.id } });
      let o = (await api(admin).get(`/orders/${row.id}`)).body;
      expect(o).toMatchObject({ status: 'B', draft: true, poNo: null, quotation: { id: q.id }, paymentTermId: term30, terms: [{ term: 'Payment Terms', text: '30% advance' }] });
      expect(o.lines).toEqual([expect.objectContaining({ itemId: item, qty: '3', listRate: '1000' })]);
      expect(o.deliveryDate).toBeTruthy(); // order date plus the longest line delivery time
      expect((await act(approver, o, 'approve')).body.code).toBe('INVALID_STATUS'); // a draft is booked first
      expect((await act(admin, o, 'book')).body.code).toBe('BOOKING_INCOMPLETE');
      o = (await api(admin).put(`/orders/${o.id}`, {
        docDate: o.docDate.slice(0, 10), deliveryDate: o.deliveryDate.slice(0, 10), partyId: party, poNo: 'PO-FROM-QT', poDate: o.docDate.slice(0, 10), orderType: 'PR_CUST',
        paymentTermId: term30, terms: o.terms, lines: [{ itemId: item, qty: 3 }], rowVersion: o.rowVersion,
      })).body;
      expect(o).toMatchObject({ draft: true, revision: 0 }); // drafts are not revisions
      o = (await act(admin, o, 'book')).body;
      expect(o).toMatchObject({ draft: false, status: 'B', enteredByName: expect.any(String) });
      expect((await act(approver, o, 'approve')).body.status).toBe('A');
    });
  });

  describe('order clearance (gate 1)', () => {
    it('an order moves to planning only once cleared by order control, who confirm terms and advance; order.confirmed is raised', async () => {
      const seen: OrderConfirmedEvent[] = [];
      const events = t.app.get(EventEmitter2);
      const listener = (e: OrderConfirmedEvent) => { seen.push(e); };
      events.on(ORDER_CONFIRMED, listener);
      let o = await approved();
      expect((await api(control).get('/orders/clearance')).body.items.map((x: Doc) => x.id)).toContain(o.id);

      const early = await act(admin, o, 'plan');
      expect(early.body.code).toBe('INVALID_STATUS');
      expect(early.body.message).toMatch(/not cleared/);
      const own = await act(admin, o, 'clear', clearance(o));
      expect([own.status, own.body.code]).toEqual([403, 'MAKER_CHECKER']);
      expect((await act(control, o, 'clear', clearance(o, { paymentTermsConfirmed: false }))).body.code).toBe('PAYMENT_TERMS_NOT_CONFIRMED');
      expect((await act(control, o, 'clear', clearance(o, { advanceReceived: 100 }))).body.code).toBe('ADVANCE_NOT_RECEIVED');
      expect((await act(control, o, 'clear', clearance(o, { confirmedAmount: 99999 }))).body.code).toBe('CONFIRMED_ABOVE_TOTAL');

      const res = await act(control, o, 'clear', clearance(o, { confirmedAmount: 3000, remarks: 'Advance received by bank transfer' }));
      expect(res.status).toBe(200);
      o = res.body;
      expect(o).toMatchObject({ paymentTermsConfirmed: true, confirmedAmount: '3000', advanceReceived: '991.2', clearedByName: 'Sample control', clearanceRemarks: 'Advance received by bank transfer' });
      expect(o.clearedAt).toBeTruthy();
      expect(seen).toEqual([expect.objectContaining({ orderId: o.id, docNo: o.docNo, confirmedAmount: '3000.00', tenantId: co.id })]);
      events.off(ORDER_CONFIRMED, listener);
      expect((await act(control, o, 'clear', clearance(o))).body.code).toBe('INVALID_STATUS');
      expect((await api(control).get('/orders/clearance')).body.items.map((x: Doc) => x.id)).not.toContain(o.id);
      expect(await t.prisma.auditLog.count({ where: { entityId: o.id, action: 'CLEAR' } })).toBe(1);

      expect((await act(admin, o, 'plan')).body.planningReleasedAt).toBeTruthy();
    });

    it('only a role with Order Clearance rights clears', async () => {
      const o = await approved();
      const role = await makeRole(t.prisma, co.id, ['ord.order.view']);
      const viewer = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [role], 'viewer'))).accessToken;
      expect((await act(viewer, o, 'clear', clearance(o))).status).toBe(403);
    });
  });

  describe('stock block and split', () => {
    it('blocks no more than the stock free in the branch (none until the Phase 3 ledger) and the line needs; hold releases it', async () => {
      let o = await approved();
      const line = o.lines[0];
      expect(line).toMatchObject({ available: 0, blocked: 0, pendingToBlock: 2 });
      expect((await act(control, o, 'stock-blocks', { lines: [{ lineId: line.id, qty: 1 }] })).body.code).toBe('STOCK_NOT_AVAILABLE');

      stockOnHand(3);
      expect((await act(control, o, 'stock-blocks', { lines: [{ lineId: line.id, qty: 3 }] })).body.code).toBe('BLOCK_ABOVE_PENDING');
      o = (await act(control, o, 'stock-blocks', { lines: [{ lineId: line.id, qty: 2 }], remarks: 'For first dispatch' })).body;
      expect(o.lines[0]).toMatchObject({ blocked: 2, pendingToBlock: 0, available: 1 });
      const other = await approved();
      expect((await act(control, other, 'stock-blocks', { lines: [{ lineId: other.lines[0].id, qty: 2 }] })).body.code).toBe('STOCK_NOT_AVAILABLE');
      expect((await api(control).get(`/orders/stock-blocks?orderId=${o.id}`)).body.items).toEqual([expect.objectContaining({ status: 'ACTIVE', qty: '2' })]);

      o = (await act(admin, o, 'hold', { reason: 'Payment delayed' })).body;
      expect(o.stockBlocks).toEqual([expect.objectContaining({ status: 'RELEASED', releaseReason: 'Order hold: Payment delayed' })]);
      expect(o.lines[0].blocked).toBe(0);
    });

    it('a block is released by hand with a reason', async () => {
      stockOnHand(100);
      const o = (await act(control, await approved(), 'stock-blocks', { lines: [{ lineId: (await approved()).lines[0].id, qty: 1 }] }));
      expect(o.body.code).toBe('NOT_FOUND'); // a line of another order
      const mine = await approved();
      const b = (await act(control, mine, 'stock-blocks', { lines: [{ lineId: mine.lines[1].id, qty: 4 }] })).body.stockBlocks[0];
      expect((await api(control).post(`/orders/stock-blocks/${b.id}/release`, { rowVersion: b.rowVersion, reason: '' })).body.code).toBe('REASON_REQUIRED');
      const rel = await api(control).post(`/orders/stock-blocks/${b.id}/release`, { rowVersion: b.rowVersion, reason: 'Stock needed for an urgent order' });
      expect(rel.body).toMatchObject({ status: 'RELEASED', releaseReason: 'Stock needed for an urgent order' });
      expect((await api(control).post(`/orders/stock-blocks/${b.id}/release`, { rowVersion: rel.body.rowVersion, reason: 'again' })).body.code).toBe('ALREADY_RELEASED');
    });

    it('splits into a linked child under the parent number; each part is cleared on its own', async () => {
      const o = await approved();
      const [a, b] = o.lines;
      const res = await act(admin, o, 'split', { lines: [{ lineId: a.id, qty: 1 }, { lineId: b.id, qty: 4 }] });
      expect(res.status).toBe(200);
      const parent = res.body;
      expect(parent.lines).toEqual([expect.objectContaining({ id: a.id, qty: '1', amount: '900' })]);
      expect(parent).toMatchObject({ taxableTotal: '900', grandTotal: '1062', children: [expect.objectContaining({ docNo: `${o.docNo}-1`, status: 'A', grandTotal: '2242' })] });
      const child = (await api(admin).get(`/orders/${parent.children[0].id}`)).body;
      expect(child).toMatchObject({ parent: { id: o.id }, poNo: o.poNo, partyId: party, status: 'A', totalQty: '5', advanceAmount: '672.6' });
      expect(child.lines.map((l: { id: string; qty: string }) => [l.id === b.id, l.qty])).toEqual([[false, '1'], [true, '4']]);
      expect((await act(admin, parent, 'split', { lines: [{ lineId: a.id, qty: 1 }] })).body.code).toBe('INVALID_SPLIT'); // parent keeps a line
      const cleared = (await act(control, child, 'clear', clearance(child))).body;
      expect((await act(admin, cleared, 'split', { lines: [{ lineId: b.id, qty: 1 }] })).body.code).toBe('INVALID_STATUS');
    });
  });

  describe('isolation and scope', () => {
    it('another company cannot list, open or change an order', async () => {
      const o = await newOrder();
      const other = await makeTenant(t.prisma, 'Other Orders Co');
      const theirs = (await signIn(t, other.code, other.admin)).accessToken;
      expect((await api(theirs).get(`/orders/${o.id}`)).status).toBe(404);
      expect((await api(theirs).get('/orders')).body.items).toEqual([]);
      expect((await act(theirs, o, 'cancel', { reason: 'x' })).status).toBe(404);
      expect((await api(theirs).post('/orders', order())).status).toBe(404); // our party is not theirs
    });

    it('orders belong to their branch and year; the other branch has its own series with its code', async () => {
      const o = await newOrder();
      expect((await api(admin, 'WK').get(`/orders/${o.id}`)).status).toBe(404);
      expect((await api(admin, 'WK').get('/orders')).body.items.map((x: Doc) => x.id)).not.toContain(o.id);
      expect((await api(admin, 'WK').post('/orders', order())).body.docNo).toBe(`${co.code}/WK/OP/00001/2627`);
    });

    it('Sales scope: a Sales user sees orders of their own and their reports\' parties only', async () => {
      const head = await makeUser(t.prisma, co.id, [co.roles.sales], 'ohead');
      const rep = await makeUser(t.prisma, co.id, [co.roles.sales], 'orep');
      const stranger = await makeUser(t.prisma, co.id, [co.roles.sales], 'ostranger');
      await t.prisma.user.update({ where: { id: rep.id }, data: { reportsToId: head.id } });
      const pRep = await t.prisma.party.create({ data: { tenantId: co.id, code: 'O-REP', name: 'Sample Rep Order Buyer', type: 'CUSTOMER', stateId: gujarat, marketingUserId: rep.id } });
      const [hTok, rTok, sTok] = await Promise.all([head, rep, stranger].map(async (u) => (await signIn(t, co.code, u)).accessToken));
      // Support books it (01 #38: Sales views orders only).
      const mine = await newOrder(control, { partyId: pRep.id, paymentTermId: undefined });
      expect((await api(rTok).get(`/orders/${mine.id}`)).status).toBe(200);
      expect((await api(hTok).get('/orders')).body.items.map((x: Doc) => x.id)).toContain(mine.id);
      expect((await api(sTok).get(`/orders/${mine.id}`)).status).toBe(404);
      expect((await api(sTok).get('/orders')).body.items.map((x: Doc) => x.id)).not.toContain(mine.id);
      expect((await api(sTok).post('/orders', order({ partyId: pRep.id }))).status).toBe(403);
    });
  });
});
