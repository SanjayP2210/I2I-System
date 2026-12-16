import { ALL_PERMISSIONS } from '@erp/shared';
import { allowDispatchWithoutStock, bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * An invented company that has sold goods, for the Phase 5 suites: two branches (HO, WK), two years, a local customer
 * and another one, a pump (18 months' warranty, with serials) and a valve, a service item, and `sale()`: an order
 * authorised, cleared, paid, released and invoiced with serial numbers. `maker` and `checker` hold every key (two
 * Admins), so each suite can show maker-checker; `seeded` signs in a user with only one seeded role.
 */
export type Doc = { id: string; rowVersion: number; [k: string]: any };
export interface World {
  t: TestApp; co: TestTenant; maker: string; checker: string; makerId: string; checkerId: string; customer: string; other: string; vendor: string; pump: string; valve: string; labour: string; godownId: string; stateId: string;
  api: (token: string, branch?: string, fy?: string) => { get: (p: string) => any; post: (p: string, b?: object) => any; put: (p: string, b: object) => any };
  /** The document moved by an action; fails the test when the API refuses it. */
  act: (token: string, path: string, d: Doc, action: string, body?: object) => Promise<Doc>;
  /** Submitted by the maker, approved by the checker. */
  approve: (path: string, d: Doc) => Promise<Doc>;
  /** An order taken from booked to issued invoice. */
  invoiceOrder: (orderId: string, opts?: { invoiceType?: string; docDate?: string; serials?: Record<string, string[]> }) => Promise<Doc>;
  sale: (lines: { itemId: string; qty: number; listRate: number }[], serials?: Record<string, string[]>, docDate?: string) => Promise<Doc>;
  serialId: (no: string) => Promise<string>;
  seeded: (role: string) => Promise<string>;
  /** A user with only the seeded Sales role who is the marketing person of `customer`: the Sales scope (own parties only) includes it. */
  salesOfCustomer: () => Promise<string>;
  withKeys: (keys: string[], name: string) => Promise<string>;
}

let n = 0;

export async function aftersalesWorld(label: string): Promise<World> {
  const t = await createTestApp();
  const co = await makeTenant(t.prisma, label);
  const stateId = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '24' } })).id;
  await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId, gstin: '24AAACS1234F1Z5' } });
  const wk = await t.prisma.branch.create({ data: { tenantId: co.id, code: 'WK', name: 'Sample Works', stateId, gstin: '24AAACS1234F1Z5' } });
  await t.prisma.userBranch.create({ data: { tenantId: co.id, userId: co.admin.id, branchId: wk.id } });
  await t.prisma.financialYear.create({ data: { tenantId: co.id, code: '2526', startDate: new Date('2025-04-01'), endDate: new Date('2026-03-31'), isCurrent: false } });
  await allowDispatchWithoutStock(t.prisma, co.id);
  const godownId = (await t.prisma.godown.findFirstOrThrow({ where: { tenantId: co.id, branchId: co.branchId } })).id;
  const maker = (await signIn(t, co.code, co.admin)).accessToken;
  const second = await makeUser(t.prisma, co.id, [await makeRole(t.prisma, co.id, [...ALL_PERMISSIONS], { name: 'Every key' })], 'checker');
  const checker = (await signIn(t, co.code, second)).accessToken;

  const party = async (code: string, name: string, type = 'CUSTOMER') => (await t.prisma.party.create({ data: { tenantId: co.id, code, name, type, stateId } })).id;
  const customer = await party('C-AS', 'Sample Aftersales Buyer');
  const other = await party('C-AS2', 'Sample Second Buyer');
  const vendor = await party('V-AS', 'Sample Parts Vendor', 'VENDOR');
  const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
  const hsn = async (code: string, description: string) => {
    const h = await t.prisma.hsn.create({ data: { tenantId: co.id, code, description, taxId: tax18.id } });
    await t.prisma.hsnRate.create({ data: { tenantId: co.id, hsnId: h.id, taxId: tax18.id, effectiveFrom: new Date('2025-01-01') } });
    return h.id;
  };
  const goods = await hsn('84137010', 'Sample pumps');
  const sac = await hsn('998719', 'Sample repair services');
  const item = async (code: string, name: string, hsnId: string, salesRate: number, extra: object = {}) =>
    (await t.prisma.item.create({ data: { tenantId: co.id, code, name, uomId: co.uomId, hsnId, salesRate, purchaseRate: Math.round(salesRate * 0.6), ...extra } })).id;
  const pump = await item('AS-PUMP', 'Sample Aftersales Pump', goods, 1000, { warrantyMonths: 18 });
  const valve = await item('AS-VALVE', 'Sample Aftersales Valve', goods, 250);
  const labour = await item('AS-LABOUR', 'Sample Repair Labour', sac, 500);

  const api: World['api'] = (token, branch = 'HO', fy = '2627') => {
    const H = { ...bearer(token), 'X-Branch': branch, 'X-FY': fy };
    return {
      get: (p) => t.http().get(`/api/v1${p}`).set(H),
      post: (p, b = {}) => t.http().post(`/api/v1${p}`).set(H).send(b),
      put: (p, b) => t.http().put(`/api/v1${p}`).set(H).send(b),
    };
  };
  const act: World['act'] = async (token, path, d, action, body = {}) => {
    const r = await api(token).post(`${path}/${d.id}/${action}`, { rowVersion: d.rowVersion, ...body });
    if (r.status !== 200) throw new Error(`${action} ${path}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body as Doc;
  };
  const approve: World['approve'] = async (path, d) => act(checker, path, await act(maker, path, d, 'submit'), 'approve');

  const invoiceOrder: World['invoiceOrder'] = async (orderId, opts = {}) => {
    let o = (await api(checker).get(`/orders/${orderId}`)).body as Doc;
    if (o.status === 'B') o = await act(checker, '/orders', o, 'approve');
    if (!o.clearedAt) o = await act(checker, '/orders', o, 'clear', { paymentTermsConfirmed: true, advanceReceived: 0, confirmedAmount: Number(o.grandTotal) });
    if (Number(o.grandTotal) > 0) {
      const now = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
      const p = await api(checker).put(`/orders/${o.id}/payment-status`, { rowVersion: now.rowVersion, paymentStatus: 'RECEIVED' });
      if (p.status !== 200) throw new Error(`payment status: ${JSON.stringify(p.body)}`);
    }
    const c = await t.prisma.invoiceClearance.findUniqueOrThrow({ where: { orderId: o.id } });
    const rel = await api(checker).post(`/orders/invoice-clearance/${c.id}/release`, { rowVersion: c.rowVersion });
    if (rel.status !== 200) throw new Error(`release: ${JSON.stringify(rel.body)}`);
    const lines = await t.prisma.orderLine.findMany({ where: { docId: o.id }, orderBy: { seq: 'asc' } });
    const inv = await api(maker).post('/dispatch/invoices', { orderId: o.id, invoiceType: opts.invoiceType ?? 'GST_TAX', docDate: opts.docDate ?? o.docDate.slice(0, 10), lines: lines.map((l) => ({ orderLineId: l.id, qty: Number(l.qty) })) });
    if (inv.status !== 201) throw new Error(`invoice: ${JSON.stringify(inv.body)}`);
    let d = inv.body as Doc;
    if (opts.serials) {
      const s = await api(maker).put(`/dispatch/invoices/${d.id}/serials`, { rowVersion: d.rowVersion, lines: Object.entries(opts.serials).map(([itemId, serials]) => ({ lineId: d.lines.find((l: Doc) => l.itemId === itemId).id, serials })) });
      if (s.status !== 200) throw new Error(`serials: ${JSON.stringify(s.body)}`);
      d = s.body;
    }
    return approve('/dispatch/invoices', d);
  };
  const sale: World['sale'] = async (lines, serials, docDate = '2026-07-20') => {
    n += 1;
    const o = await api(maker).post('/orders', { docDate: '2026-07-01', deliveryDate: '2026-09-15', partyId: customer, poNo: `PO-AS-${n}`, poDate: '2026-06-28', orderType: 'PR_STD', lines });
    if (o.status !== 201) throw new Error(`order: ${JSON.stringify(o.body)}`);
    return invoiceOrder(o.body.id, { docDate, serials });
  };

  return {
    t, co, maker, checker, makerId: co.admin.id, checkerId: second.id, customer, other, vendor, pump, valve, labour, godownId, stateId, api, act, approve, invoiceOrder, sale,
    serialId: async (no) => (await t.prisma.dispatchSerial.findFirstOrThrow({ where: { tenantId: co.id, serialNo: no, status: 'LIVE' } })).id,
    seeded: async (role) => (await signIn(t, co.code, await makeUser(t.prisma, co.id, [(co.roles as Record<string, string>)[role]], role))).accessToken,
    salesOfCustomer: async () => {
      const person = await makeUser(t.prisma, co.id, [(co.roles as Record<string, string>).sales], 'sales');
      await t.prisma.party.update({ where: { id: customer }, data: { marketingUserId: person.id } });
      return (await signIn(t, co.code, person)).accessToken;
    },
    withKeys: async (keys, name) => (await signIn(t, co.code, await makeUser(t.prisma, co.id, [await makeRole(t.prisma, co.id, keys, { name })], name.toLowerCase().replace(/\W/g, '')))).accessToken,
  };
}

/** Another company's admin, for the tenant isolation checks of a suite. */
export async function otherCompany(w: World, label: string): Promise<string> {
  const b = await makeTenant(w.t.prisma, label);
  return (await signIn(w.t, b.code, b.admin)).accessToken;
}

/**
 * The rules every document of the phase keeps, on a saved draft of `path`: neither the entry user approves nor
 * rejects; a stale rowVersion gets 409; another branch, year and company neither read nor act on it.
 */
export async function expectDocumentRules(w: World, path: string, draft: Doc, body: object): Promise<Doc> {
  const { api, maker, checker } = w;
  expect((await api(maker).put(`${path}/${draft.id}`, { ...body, rowVersion: draft.rowVersion + 7 })).status).toBe(409);
  expect((await api(maker).post(`${path}/${draft.id}/submit`, { rowVersion: draft.rowVersion + 7 })).status).toBe(409);
  const s = await w.act(maker, path, draft, 'submit');
  for (const [action, b] of [['approve', {}], ['reject', { reason: 'Mine' }]] as const) {
    const own = await api(maker).post(`${path}/${s.id}/${action}`, { rowVersion: s.rowVersion, ...b });
    expect([action, own.status, own.body.code]).toEqual([action, 403, 'MAKER_CHECKER']);
  }
  expect(await w.t.prisma.auditLog.count({ where: { entityId: s.id, action: { in: ['APPROVE_REFUSED', 'REJECT_REFUSED'] } } })).toBe(2);
  expect((await api(checker).post(`${path}/${s.id}/approve`, { rowVersion: s.rowVersion + 7 })).status).toBe(409);
  expect((await api(checker, 'WK').get(`${path}/${s.id}`)).status).toBe(404);
  expect((await api(checker, 'HO', '2526').get(`${path}/${s.id}`)).status).toBe(404);
  const foreign = await otherCompany(w, 'Foreign Co');
  expect((await api(foreign).get(`${path}/${s.id}`)).status).toBe(404);
  expect((await api(foreign).post(`${path}/${s.id}/approve`, { rowVersion: s.rowVersion })).status).toBe(404);
  expect((await api(foreign).get(path)).body.total).toBe(0);
  expect((await api(checker).post(`${path}/${s.id}/reject`, { rowVersion: s.rowVersion })).body.code).toBe('REASON_REQUIRED');
  const r = await w.act(checker, path, s, 'reject', { reason: 'Sample: check the details' });
  expect(r.status).toBe('RJ');
  return r;
}
