import { EventEmitter2 } from '@nestjs/event-emitter';
import { PRODUCTION_COMPLETED, ProductionCompletedEvent } from '../src/production/prod-order.service';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 2c: the order edit path (hold, edit, approve again, with revisions), part codes, master BOM (Design only,
 * revisions, Approval Rules), order BOM (copied on authorisation, changed for one order, master untouched, BOM status),
 * planning dates and production orders (clearance gate, own approval, progress to Part Execute, production.completed).
 * Tenant isolation, branch and Sales scope, hidden cost, stale rowVersion and maker-checker. Sample data only.
 */
describe('BOM and production (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let approver: string;
  let design: string;
  let control: string;
  let production: string;
  let gujarat: string;
  let party: string;
  let pump: string; // a standard product with a master BOM
  let machine: string; // a fully custom machine: no master BOM
  let shaft: string;
  let bolt: string;
  let seal: string;

  const H = (token: string, branch = 'HO') => ({ ...bearer(token), 'X-Branch': branch, 'X-FY': '2627' });
  const api = (token: string, branch?: string) => ({
    get: (p: string) => t.http().get(`/api/v1${p}`).set(H(token, branch)),
    post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H(token, branch)).send(b),
    put: (p: string, b: object) => t.http().put(`/api/v1${p}`).set(H(token, branch)).send(b),
  });
  type Doc = { id: string; rowVersion: number; [k: string]: any };
  const orderBody = (over: Record<string, unknown> = {}) => ({
    docDate: '2026-07-01', deliveryDate: '2026-09-15', partyId: party, poNo: 'PO-PRD-1', poDate: '2026-06-28', orderType: 'PR_STD',
    lines: [{ itemId: pump, qty: 2 }], ...over,
  });
  const orderAct = (token: string, o: Doc, action: string, body: Record<string, unknown> = {}) => api(token).post(`/orders/${o.id}/${action}`, { rowVersion: o.rowVersion, ...body });
  const bomAct = (token: string, b: Doc, action: string, body: Record<string, unknown> = {}) => api(token).post(`/production/boms/${b.id}/${action}`, { rowVersion: b.rowVersion, ...body });
  const prodAct = (token: string, p: Doc, action: string, body: Record<string, unknown> = {}) => api(token).post(`/production/orders/${p.id}/${action}`, { rowVersion: p.rowVersion, ...body });

  const newOrder = async (over: Record<string, unknown> = {}, token = admin): Promise<Doc> => {
    const res = await api(token).post('/orders', orderBody(over));
    expect(res.status).toBe(201);
    return res.body;
  };
  const authorised = async (over: Record<string, unknown> = {}) => (await orderAct(approver, await newOrder(over), 'approve')).body as Doc;
  /** Authorised, cleared by order control and moved to planning: ready for a production order. */
  const planned = async (over: Record<string, unknown> = {}) => {
    const a = await authorised(over);
    const c = (await orderAct(control, a, 'clear', { paymentTermsConfirmed: true, advanceReceived: 0, confirmedAmount: Number(a.grandTotal) })).body;
    const p = await orderAct(control, c, 'plan');
    expect(p.status).toBe(200);
    return p.body as Doc;
  };
  /** An authorised master BOM for the pump: shaft x1, bolt x8 with 5 % scrap. */
  const pumpBom = async () => {
    const b = await api(design).post('/production/boms', { itemId: pump, lines: [{ itemId: shaft, qty: 1 }, { itemId: bolt, qty: 8, scrapPct: 5 }] });
    expect(b.status).toBe(201);
    const s = (await bomAct(design, b.body, 'submit')).body;
    const a = await bomAct(approver, s, 'approve');
    expect(a.body.status).toBe('AU');
    return a.body as Doc;
  };

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Production Co');
    gujarat = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '24' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId: gujarat } });
    const wk = await t.prisma.branch.create({ data: { tenantId: co.id, code: 'WK', name: 'Sample Works', stateId: gujarat } });
    await t.prisma.userBranch.create({ data: { tenantId: co.id, userId: co.admin.id, branchId: wk.id } });
    admin = (await signIn(t, co.code, co.admin)).accessToken;

    party = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-PRD', name: 'Sample Machine Buyer', type: 'CUSTOMER', stateId: gujarat } })).id;
    const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
    const hsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '84138190', description: 'Sample machines', taxId: tax18.id } });
    await t.prisma.hsnRate.create({ data: { tenantId: co.id, hsnId: hsn.id, taxId: tax18.id, effectiveFrom: new Date('2025-01-01') } });
    const item = async (code: string, name: string, purchaseRate = 0, salesRate = 0) =>
      (await t.prisma.item.create({ data: { tenantId: co.id, code, name, uomId: co.uomId, hsnId: hsn.id, purchaseRate, salesRate } })).id;
    pump = await item('PRD-PUMP', 'Sample Pump Model A', 0, 50000);
    machine = await item('PRD-CUST', 'Sample Custom Machine', 0, 250000);
    shaft = await item('PRD-SHAFT', 'Sample Shaft', 1200);
    bolt = await item('PRD-BOLT', 'Sample Bolt M8', 10);
    seal = await item('PRD-SEAL', 'Sample Seal Kit', 300);

    const head = await makeRole(t.prisma, co.id, ['ord.order.view', 'ord.order.approve', 'prd.bom.view', 'prd.bom.approve', 'prd.order.view', 'prd.order.approve'], { name: 'Works Head' });
    approver = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [head], 'approver'))).accessToken;
    design = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.design], 'design'))).accessToken;
    control = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.order_control], 'control'))).accessToken;
    production = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.production], 'production'))).accessToken;
  });
  afterAll(() => t.close());
  afterEach(() => jest.restoreAllMocks());

  describe('order edit path', () => {
    it('an authorised order is held, edited and authorised again, each step with its revision', async () => {
      let o = await authorised();
      expect(o).toMatchObject({ status: 'A', revision: 0 });
      o = (await orderAct(admin, o, 'hold', { reason: 'Customer changes the quantity' })).body;
      expect(o).toMatchObject({ status: 'H', revision: 0 });
      const edited = await api(admin).put(`/orders/${o.id}`, { ...orderBody({ lines: [{ itemId: pump, qty: 3 }] }), rowVersion: o.rowVersion });
      expect(edited.status).toBe(200);
      o = edited.body;
      expect(o).toMatchObject({ status: 'H', revision: 1, authBy: null, clearedAt: null, totalQty: '3' });
      expect(o.revisions).toEqual([expect.objectContaining({ revision: 0, status: 'H' })]);
      expect((await orderAct(admin, o, 'release')).body.code).toBe('INVALID_STATUS'); // its authorisation is void: approve, not release
      expect((await orderAct(admin, o, 'approve')).status).toBe(403); // the editor is now the maker
      o = (await orderAct(approver, o, 'approve')).body;
      expect(o).toMatchObject({ status: 'A', revision: 1, authByName: 'Sample approver' });
      const log = await t.prisma.auditLog.findMany({ where: { entityId: o.id, action: { in: ['AUTHORISE', 'HOLD', 'UPDATE'] } }, orderBy: { createdAt: 'asc' } });
      expect(log.map((a) => [a.action, (a.after as { revision?: number }).revision])).toEqual([['AUTHORISE', 0], ['HOLD', 0], ['UPDATE', 1], ['AUTHORISE', 1]]);
      expect((await api(admin).put(`/orders/${o.id}`, { ...orderBody(), rowVersion: o.rowVersion })).body.code).toBe('INVALID_STATUS'); // not without a hold
    });

    it('a cleared order loses its clearance when edited, so gate 1 runs again', async () => {
      const p = await planned();
      const h = (await orderAct(admin, p, 'hold', { reason: 'Rework terms' })).body;
      const e = (await api(admin).put(`/orders/${h.id}`, { ...orderBody(), rowVersion: h.rowVersion })).body;
      expect(e).toMatchObject({ clearedAt: null, planningReleasedAt: null, confirmedAmount: '0' });
      const a = (await orderAct(approver, e, 'approve')).body;
      expect((await orderAct(control, a, 'plan')).body.code).toBe('INVALID_STATUS');
    });
  });

  describe('part codes', () => {
    it('Design creates part codes in the Item Master from the company rule (group, type, year, serial)', async () => {
      const s = (await api(admin).get('/settings')).body;
      expect(s.partCodePattern).toBe('{G}{T}{YY}{N:4}');
      const yy = String(new Date().getUTCFullYear()).slice(2);
      const a = await api(design).post('/masters/items', { name: 'Sample Bracket', uomId: co.uomId, itemGroup: '03', itemType: 'TP', source: 'MFG_INHOUSE' });
      expect(a.status).toBe(201);
      expect(a.body.code).toBe(`03TP${yy}0001`);
      const b = await api(design).post('/masters/items', { name: 'Sample Bracket 2', uomId: co.uomId, itemGroup: '03', itemType: 'tp' });
      expect(b.body.code).toBe(`03TP${yy}0002`);
      expect((await api(design).post('/masters/items', { name: 'No group', uomId: co.uomId, itemType: 'TP' })).body.fieldErrors[0].field).toBe('itemGroup');
      expect((await api(design).post('/masters/items', { code: 'HAND-1', name: 'Typed code', uomId: co.uomId })).body.code).toBe('HAND-1');
      expect((await api(design).post('/masters/items', { name: 'Bad source', uomId: co.uomId, itemGroup: '03', itemType: 'TP', source: 'MAGIC' })).status).toBe(400);
    });
    it('the rule is a company setting, checked when saved', async () => {
      const s = (await api(admin).get('/settings')).body;
      const bad = await api(admin).put('/settings', { partCodePattern: '{G}{X}{N:4}', rowVersion: s.rowVersion });
      expect(bad.body.fieldErrors[0].field).toBe('partCodePattern');
      const ok = await api(admin).put('/settings', { partCodePattern: 'RM-{YYYY}-{N:3}', rowVersion: s.rowVersion });
      expect(ok.status).toBe(200);
      expect((await api(design).post('/masters/items', { name: 'Sample Raw Bar', uomId: co.uomId })).body.code).toBe(`RM-${new Date().getUTCFullYear()}-001`);
      await api(admin).put('/settings', { partCodePattern: '{G}{T}{YY}{N:4}', rowVersion: ok.body.rowVersion });
    });
  });

  describe('master BOM', () => {
    let bom: Doc;
    beforeAll(async () => { bom = await pumpBom(); });

    it('one per product model, with lines of item, quantity, unit and scrap; only Design creates it', async () => {
      expect(bom).toMatchObject({ itemId: pump, revision: 0, status: 'AU', name: 'Sample Pump Model A' });
      expect(bom.lines.map((l: Doc) => [l.item.code, l.qty, l.uom.code, l.scrapPct])).toEqual([['PRD-SHAFT', '1', 'NOS', '0'], ['PRD-BOLT', '8', 'NOS', '5']]);
      expect(bom.costPrice).toBe(1284); // 1200 + 8 x 10 x 1.05
      expect((await api(design).post('/production/boms', { itemId: pump, lines: [{ itemId: shaft, qty: 1 }] })).body.code).toBe('BOM_EXISTS');
      expect((await api(production).post('/production/boms', { itemId: seal, lines: [{ itemId: bolt, qty: 1 }] })).status).toBe(403);
      expect((await api(production).get(`/production/boms/${bom.id}`)).status).toBe(403);
    });

    it('only approved, active items; lines are checked', async () => {
      await t.prisma.item.update({ where: { id: seal }, data: { isActive: false } });
      expect((await api(design).post('/production/boms', { itemId: machine, lines: [{ itemId: seal, qty: 1 }] })).body.code).toBe('MASTER_NOT_APPROVED');
      await t.prisma.item.update({ where: { id: seal }, data: { isActive: true } });
      expect((await api(design).post('/production/boms', { itemId: machine, lines: [{ itemId: machine, qty: 1 }] })).body.code).toBe('INVALID_BOM');
      expect((await api(design).post('/production/boms', { itemId: machine, lines: [{ itemId: seal, qty: 1, scrapPct: 100 }] })).status).toBe(400);
    });

    it('maker-checker: the submitter cannot approve or reject; a reject needs a reason', async () => {
      const b = (await api(design).post('/production/boms', { itemId: seal, lines: [{ itemId: bolt, qty: 4 }] })).body;
      const s = (await bomAct(design, b, 'submit')).body;
      const designer = await t.prisma.user.findFirstOrThrow({ where: { tenantId: co.id, username: { startsWith: 'design' } } });
      await t.prisma.userRole.create({ data: { tenantId: co.id, userId: designer.id, roleId: (await makeRole(t.prisma, co.id, ['prd.bom.approve'])) } });
      expect((await bomAct(design, s, 'approve')).status).toBe(403);
      expect((await bomAct(design, s, 'reject', { reason: 'self' })).status).toBe(403);
      expect((await bomAct(approver, s, 'reject')).body.code).toBe('REASON_REQUIRED');
      const r = (await bomAct(approver, s, 'reject', { reason: 'Add the gasket' })).body;
      expect(r).toMatchObject({ status: 'RJ', reason: 'Add the gasket' });
      expect(await t.prisma.auditLog.count({ where: { entityId: b.id, action: { in: ['APPROVE_REFUSED', 'REJECT_REFUSED'] } } })).toBe(2);
    });

    it('approval goes through the Approval Rules: only the step\'s role approves', async () => {
      const qa = await makeRole(t.prisma, co.id, ['prd.bom.view', 'prd.bom.approve'], { name: 'BOM Checker' });
      const rule = await t.prisma.approvalRule.create({ data: { tenantId: co.id, docType: 'prd.bom', step: 1, roleId: qa } });
      const checker = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [qa], 'checker'))).accessToken;
      const b = (await api(design).post('/production/boms', { itemId: machine, lines: [{ itemId: shaft, qty: 2 }] })).body;
      const s = (await bomAct(design, b, 'submit')).body;
      expect(s.approvalStep).toBe(1);
      expect((await bomAct(approver, s, 'approve')).status).toBe(403);
      expect((await bomAct(checker, s, 'approve')).body.status).toBe('AU');
      await t.prisma.approvalRule.delete({ where: { id: rule.id } });
      // The custom machine keeps no master BOM for the tests below.
      await t.prisma.bom.delete({ where: { id: b.id } });
    });

    it('an authorised BOM is changed only by a revision: R+1, back to draft, the authorised version kept; stale saves get 409', async () => {
      const b = (await api(design).post('/production/boms', { itemId: shaft, lines: [{ itemId: bolt, qty: 2 }] })).body;
      const a = (await bomAct(approver, (await bomAct(design, b, 'submit')).body, 'approve')).body;
      expect((await api(design).put(`/production/boms/${a.id}`, { itemId: shaft, lines: [{ itemId: bolt, qty: 3 }], rowVersion: a.rowVersion })).body.code).toBe('INVALID_STATUS');
      expect((await bomAct(design, a, 'revise')).body).toMatchObject({ status: 'DR', revision: 1, revisions: [expect.objectContaining({ revision: 0 })] });
      expect((await bomAct(design, a, 'revise')).status).toBe(400); // already a draft: refused by its status
      const r = (await api(design).get(`/production/boms/${a.id}`)).body;
      const saved = await api(design).put(`/production/boms/${a.id}`, { itemId: shaft, lines: [{ itemId: bolt, qty: 3 }], rowVersion: r.rowVersion });
      expect(saved.body.lines[0].qty).toBe('3');
      expect((await api(design).put(`/production/boms/${a.id}`, { itemId: shaft, lines: [{ itemId: bolt, qty: 4 }], rowVersion: r.rowVersion })).status).toBe(409);
      expect((await bomAct(design, r, 'submit')).status).toBe(409);
    });
  });

  describe('order BOM', () => {
    it('authorising an order copies the master BOM into its order BOM; Design changes it for that order only, the master never', async () => {
      const masterBefore = await t.prisma.bomLine.findMany({ where: { bom: { itemId: pump } }, orderBy: { seq: 'asc' } });
      const o = await authorised();
      expect(o.bomStatus).toBe('FULL');
      const ob = (await api(design).get(`/production/order-boms/${o.id}`)).body;
      expect(ob.orderBom.lines.map((l: Doc) => [l.item.code, l.qty, l.origin, l.masterRevision, l.requiredQty])).toEqual([
        ['PRD-SHAFT', '1', 'MASTER', 0, 2], ['PRD-BOLT', '8', 'MASTER', 0, 16.8],
      ]);
      const [s, b] = ob.orderBom.lines;
      const changed = await api(design).put(`/production/order-boms/${o.id}`, {
        rowVersion: ob.orderBom.rowVersion,
        lines: [{ id: s.id, productItemId: pump, itemId: shaft, qty: 2 }, { productItemId: pump, itemId: seal, qty: 1 }], // bolt removed, seal added
      });
      expect(changed.status).toBe(200);
      expect(changed.body.orderBom.lines.map((l: Doc) => [l.item.code, l.origin, l.changed])).toEqual([['PRD-SHAFT', 'MASTER', true], ['PRD-SEAL', 'ADDED', false]]);
      expect(changed.body.orderBom.lines.map((l: Doc) => l.id)).not.toContain(b.id);
      expect(await t.prisma.bomLine.findMany({ where: { bom: { itemId: pump } }, orderBy: { seq: 'asc' } })).toEqual(masterBefore);
      // Stale rowVersion: 409, nothing changes. Audited.
      expect((await api(design).put(`/production/order-boms/${o.id}`, { rowVersion: ob.orderBom.rowVersion, lines: [] })).status).toBe(409);
      expect(await t.prisma.auditLog.count({ where: { entity: 'prd.order_bom', entityId: ob.orderBom.id, action: { in: ['CREATE', 'UPDATE'] } } })).toBe(2);
      // Only Design (and Admin) edit an order BOM; Production may not.
      expect((await api(production).put(`/production/order-boms/${o.id}`, { rowVersion: changed.body.orderBom.rowVersion, lines: [] })).status).toBe(403);
    });

    it('a fully custom machine starts from an empty order BOM and shows red until Design adds lines', async () => {
      const o = await authorised({ lines: [{ itemId: machine, qty: 1 }, { itemId: pump, qty: 1 }] });
      expect(o.bomStatus).toBe('PARTIAL');
      const solo = await authorised({ lines: [{ itemId: machine, qty: 1 }] });
      expect(solo.bomStatus).toBe('NONE');
      const list = (await api(admin).get('/orders')).body.items as Doc[];
      expect(list.find((r) => r.id === solo.id)?.bomStatus).toBe('NONE');
      const missing = (await api(design).get('/production/order-boms?missing=true')).body.items as Doc[];
      expect(missing.map((r) => r.id)).toContain(solo.id);
      expect(missing.map((r) => r.id)).not.toContain(o.id);
      const ob = (await api(design).get(`/production/order-boms/${solo.id}`)).body;
      expect(ob.orderBom.lines).toEqual([]);
      const filled = (await api(design).put(`/production/order-boms/${solo.id}`, { rowVersion: ob.orderBom.rowVersion, lines: [{ productItemId: machine, itemId: shaft, qty: 4 }] })).body;
      expect(filled.bomStatus).toBe('FULL');
      expect((await api(design).put(`/production/order-boms/${solo.id}`, { rowVersion: filled.orderBom.rowVersion, lines: [{ productItemId: shaft, itemId: bolt, qty: 4 }] })).body.code).toBe('INVALID_BOM');
    });

    it('copy from the master once one is approved after the order; refused on a booked or cancelled order', async () => {
      const o = await authorised({ lines: [{ itemId: seal, qty: 3 }] });
      expect(o.bomStatus).toBe('NONE'); // the seal kit's BOM was rejected above
      const b = await t.prisma.bom.findFirstOrThrow({ where: { tenantId: co.id, itemId: seal } });
      const fixed = (await api(design).put(`/production/boms/${b.id}`, { itemId: seal, lines: [{ itemId: bolt, qty: 4 }], rowVersion: b.rowVersion })).body;
      await bomAct(approver, (await bomAct(design, fixed, 'submit')).body, 'approve');
      const ob = (await api(design).get(`/production/order-boms/${o.id}`)).body;
      const copied = await api(design).post(`/production/order-boms/${o.id}/copy-master`, { rowVersion: ob.orderBom.rowVersion });
      expect(copied.body).toMatchObject({ bomStatus: 'FULL', orderBom: { lines: [expect.objectContaining({ origin: 'MASTER', requiredQty: 12 })] } });
      const booked = await newOrder();
      expect((await api(design).post(`/production/order-boms/${booked.id}/copy-master`, {})).body.code).toBe('INVALID_STATUS');
    });
  });

  describe('planning and production order', () => {
    it('no production order for an order not cleared, not in planning, or without a BOM', async () => {
      const a = await authorised();
      const body = (o: Doc, over: Record<string, unknown> = {}) => ({ orderId: o.id, itemId: pump, qty: 1, docDate: '2026-07-10', ...over });
      const notCleared = await api(production).post('/production/orders', body(a));
      expect(notCleared.body.code).toBe('ORDER_NOT_CLEARED');
      expect(await t.prisma.auditLog.count({ where: { entity: 'prd.order', action: 'GATE_REFUSED', entityId: a.id } })).toBe(1);
      const c = (await orderAct(control, a, 'clear', { paymentTermsConfirmed: true, advanceReceived: 0, confirmedAmount: Number(a.grandTotal) })).body;
      expect((await api(production).post('/production/orders', body(c))).body.code).toBe('ORDER_NOT_PLANNED');
      const custom = await planned({ lines: [{ itemId: machine, qty: 1 }] });
      expect((await api(production).post('/production/orders', body(custom, { itemId: machine }))).body.code).toBe('BOM_REQUIRED');
      expect((await api(production).post('/production/orders', body(custom, { itemId: pump }))).body.code).toBe('NOT_ON_ORDER');
      expect((await api(production).get('/production/orders/eligible')).body.map((o: Doc) => o.id)).not.toContain(c.id);
    });

    it('plans dates, raises a PROD order with the branch code, approves it, and progress moves the order to Part Execute then completes', async () => {
      const p = await planned();
      expect((await api(control).put(`/orders/${p.id}/plan-dates`, { rowVersion: p.rowVersion, productionStart: '2026-07-20', productionEnd: '2026-07-10' })).body.code).toBe('INVALID_DATES');
      const d = await api(control).put(`/orders/${p.id}/plan-dates`, { rowVersion: p.rowVersion, designStart: '2026-07-05', designEnd: '2026-07-08', productionStart: '2026-07-10', productionEnd: '2026-07-25' });
      expect(d.body).toMatchObject({ productionStart: '2026-07-10T00:00:00.000Z' });
      expect((await api(control).get('/orders/planning')).body.items.map((o: Doc) => o.id)).toContain(p.id);
      const elig = (await api(production).get('/production/orders/eligible')).body.find((o: Doc) => o.id === p.id);
      expect(elig.products).toEqual([expect.objectContaining({ itemId: pump, orderQty: 2, pendingQty: 2, bomLines: 2 })]);

      const created = await api(production).post('/production/orders', { orderId: p.id, itemId: pump, qty: 2, docDate: '2026-07-10' });
      expect(created.status).toBe(201);
      let po = created.body as Doc;
      expect(po).toMatchObject({ docNo: `${co.code}/HO/PROD/00001/2627`, status: 'DR', prodType: 'SO', plannedStart: '2026-07-10T00:00:00.000Z', plannedEnd: '2026-07-25T00:00:00.000Z' });
      expect((await api(production).post('/production/orders', { orderId: p.id, itemId: pump, qty: 1, docDate: '2026-07-10' })).body.code).toBe('QTY_ABOVE_PENDING');
      expect((await prodAct(production, po, 'progress', { qty: 1, entryDate: '2026-07-12' })).body.code).toBe('INVALID_STATUS');

      po = (await prodAct(production, po, 'submit')).body;
      expect(po.status).toBe('SB');
      const prodHead = await makeRole(t.prisma, co.id, ['prd.order.approve'], { name: 'Production approver' });
      const self = await t.prisma.user.findFirstOrThrow({ where: { tenantId: co.id, username: { startsWith: 'production' } } });
      await t.prisma.userRole.create({ data: { tenantId: co.id, userId: self.id, roleId: prodHead } });
      expect((await prodAct(production, po, 'approve')).status).toBe(403); // maker-checker
      po = (await prodAct(approver, po, 'approve')).body;
      expect(po).toMatchObject({ status: 'AU', authByName: 'Sample approver' });

      const emit = jest.spyOn(t.app.get(EventEmitter2), 'emitAsync');
      expect((await prodAct(production, po, 'progress', { qty: 3, entryDate: '2026-07-12' })).body.code).toBe('INVALID_QTY');
      po = (await prodAct(production, po, 'progress', { qty: 1, entryDate: '2026-07-12', remarks: 'First unit assembled' })).body;
      expect(po).toMatchObject({ status: 'AU', completedQty: '1', order: { status: 'PE' } });
      expect(po.startedAt).toBeTruthy();
      expect(emit).not.toHaveBeenCalledWith(PRODUCTION_COMPLETED, expect.anything());
      expect((await prodAct(admin, po, 'cancel', { reason: 'late' })).body.code).toBe('INVALID_STATUS'); // part produced
      po = (await prodAct(production, po, 'progress', { qty: 1, entryDate: '2026-07-20' })).body;
      expect(po).toMatchObject({ status: 'CL', completedQty: '2' });
      expect(po.progress).toHaveLength(2);
      expect(emit).toHaveBeenCalledWith(PRODUCTION_COMPLETED, expect.objectContaining<Partial<ProductionCompletedEvent>>({ prodOrderId: po.id, orderId: p.id, qty: '2' }));
      const orderLog = await t.prisma.auditLog.findFirstOrThrow({ where: { entityId: p.id, action: 'PART_EXECUTE' } });
      expect(orderLog).toMatchObject({ before: { status: 'A' }, after: { status: 'PE' } });

      // The order cannot be edited once production exists, even when held.
      const o = (await api(admin).get(`/orders/${p.id}`)).body;
      expect(o.prodOrders).toEqual([expect.objectContaining({ docNo: po.docNo, status: 'CL' })]);
      const held = (await orderAct(admin, o, 'hold', { reason: 'Check' })).body;
      expect((await api(admin).put(`/orders/${p.id}`, { ...orderBody(), rowVersion: held.rowVersion })).body.code).toBe('PRODUCTION_STARTED');
    });

    it('stale rowVersion, rejected and cancelled production orders; progress waits while the order is held', async () => {
      const p = await planned();
      const po = (await api(production).post('/production/orders', { orderId: p.id, itemId: pump, qty: 1, docDate: '2026-07-10' })).body as Doc;
      const s = (await prodAct(production, po, 'submit')).body;
      expect((await prodAct(production, po, 'submit')).status).toBe(400); // already submitted: refused by status
      expect((await api(production).put(`/production/orders/${po.id}`, { orderId: p.id, itemId: pump, qty: 1, docDate: '2026-07-11', rowVersion: po.rowVersion })).body.code).toBe('INVALID_STATUS');
      const r = (await prodAct(approver, s, 'reject', { reason: 'Wrong quantity' })).body;
      expect(r.status).toBe('RJ');
      expect((await api(production).put(`/production/orders/${po.id}`, { orderId: p.id, itemId: pump, qty: 2, docDate: '2026-07-11', rowVersion: s.rowVersion })).status).toBe(409);
      const e = (await api(production).put(`/production/orders/${po.id}`, { orderId: p.id, itemId: pump, qty: 2, docDate: '2026-07-11', rowVersion: r.rowVersion })).body;
      expect(e.qty).toBe('2');
      const a = (await prodAct(approver, (await prodAct(production, e, 'submit')).body, 'approve')).body;
      const o = (await api(admin).get(`/orders/${p.id}`)).body;
      await orderAct(admin, o, 'hold', { reason: 'Payment query' });
      expect((await prodAct(production, a, 'progress', { qty: 1, entryDate: '2026-07-12' })).body.code).toBe('ORDER_NOT_LIVE');
      expect((await prodAct(admin, a, 'cancel')).body.code).toBe('REASON_REQUIRED');
      expect((await prodAct(admin, a, 'cancel', { reason: 'Order on hold' })).body).toMatchObject({ status: 'CN', reason: 'Order on hold' });
    });
  });

  describe('isolation and scope', () => {
    it('another company cannot see or change BOMs, order BOMs or production orders', async () => {
      const other = await makeTenant(t.prisma, 'Other Production Co');
      const otherAdmin = (await signIn(t, other.code, other.admin)).accessToken;
      const bom = await t.prisma.bom.findFirstOrThrow({ where: { tenantId: co.id } });
      const po = await t.prisma.prodOrder.findFirstOrThrow({ where: { tenantId: co.id } });
      const order = await t.prisma.order.findFirstOrThrow({ where: { tenantId: co.id, orderBom: { isNot: null } } });
      expect((await api(otherAdmin).get(`/production/boms/${bom.id}`)).status).toBe(404);
      expect((await api(otherAdmin).put(`/production/boms/${bom.id}`, { itemId: bom.itemId, lines: [], rowVersion: bom.rowVersion })).status).toBe(404);
      expect((await api(otherAdmin).get(`/production/order-boms/${order.id}`)).status).toBe(404);
      expect((await api(otherAdmin).get(`/production/orders/${po.id}`)).status).toBe(404);
      expect((await api(otherAdmin).post(`/production/orders/${po.id}/progress`, { rowVersion: po.rowVersion, qty: 1, entryDate: '2026-07-12' })).status).toBe(404);
      expect((await api(otherAdmin).post('/production/orders', { orderId: order.id, itemId: pump, qty: 1, docDate: '2026-07-10' })).status).toBe(404);
      expect((await api(otherAdmin).get('/production/boms')).body.items).toEqual([]);
      expect((await api(otherAdmin).get('/production/orders')).body.items).toEqual([]);
    });

    it('branch scope: a production order of one branch is not seen from another', async () => {
      const po = await t.prisma.prodOrder.findFirstOrThrow({ where: { tenantId: co.id, branchId: co.branchId } });
      expect((await api(admin, 'WK').get(`/production/orders/${po.id}`)).status).toBe(404);
      expect((await api(admin, 'WK').get('/production/orders')).body.items).toEqual([]);
    });

    it('Sales scope: a user limited to own parties sees only their parties\' order BOMs and production orders', async () => {
      const limited = await makeRole(t.prisma, co.id, ['prd.order_bom.view', 'prd.order.view'], { name: 'Own parties only' });
      await t.prisma.role.update({ where: { id: limited }, data: { ownPartiesOnly: true } });
      const rep = await makeUser(t.prisma, co.id, [limited], 'prdrep');
      const tok = (await signIn(t, co.code, rep)).accessToken;
      const po = await t.prisma.prodOrder.findFirstOrThrow({ where: { tenantId: co.id, branchId: co.branchId } });
      expect((await api(tok).get(`/production/orders/${po.id}`)).status).toBe(404);
      expect((await api(tok).get(`/production/order-boms/${po.orderId}`)).status).toBe(404);
      expect((await api(tok).get('/production/orders')).body.items).toEqual([]);
      await t.prisma.party.update({ where: { id: party }, data: { marketingUserId: rep.id } });
      expect((await api(tok).get(`/production/orders/${po.id}`)).status).toBe(200);
      await t.prisma.party.update({ where: { id: party }, data: { marketingUserId: null } });
    });

    it('hidden fields: a role that hides cost price never receives BOM costs', async () => {
      const r = await makeRole(t.prisma, co.id, ['prd.bom.view', 'prd.order_bom.view'], { hidden: ['cost_price'] });
      const tok = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [r], 'nocost'))).accessToken;
      const bom = await t.prisma.bom.findFirstOrThrow({ where: { tenantId: co.id, itemId: pump } });
      const res = (await api(tok).get(`/production/boms/${bom.id}`)).body;
      expect(res).not.toHaveProperty('costPrice');
      expect(res.lines[0]).not.toHaveProperty('costPrice');
      expect(JSON.stringify(res)).not.toMatch(/purchaseRate/);
      const order = await t.prisma.order.findFirstOrThrow({ where: { tenantId: co.id, orderBom: { lines: { some: {} } } } });
      const ob = (await api(tok).get(`/production/order-boms/${order.id}`)).body;
      expect(ob.orderBom).not.toHaveProperty('costPrice');
      expect(ob.orderBom.lines[0]).not.toHaveProperty('costPrice');
      expect((await api(admin).get(`/production/boms/${bom.id}`)).body.costPrice).toBe(1284);
    });
  });
});
