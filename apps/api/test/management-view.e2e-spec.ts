import { aftersalesWorld, Doc, otherCompany, World } from './aftersales-setup';
import { makeRole, makeUser, signIn } from './helpers';

/**
 * Phase 6e: the Management View. The figures of sample documents worked out by hand, each tile's report agreeing with it,
 * branch and year scope, hidden costs, the own-parties refusal, rights and tenant isolation.
 * Sales in July: 2 pumps x 1000 + 1 valve x 250 = 2250 before tax, 405 of GST, 2655 in all; 1000 of it received.
 */
describe('Management View (6e, e2e)', () => {
  let w: World;
  let inv: Doc;
  let owner: string;
  const PATH = '/reports/management';
  const view = async (token = owner, q = '', branch?: string, fy?: string): Promise<Doc> => { const r = await w.api(token, branch, fy).get(`${PATH}${q}`); expect([r.status, r.body.code]).toEqual([200, undefined]); return r.body; };

  beforeAll(async () => {
    w = await aftersalesWorld('Manage Co');
    inv = await w.sale([{ itemId: w.pump, qty: 2, listRate: 1000 }, { itemId: w.valve, qty: 1, listRate: 250 }]);
    owner = await w.seeded('owner');
    const bank = (await w.t.prisma.ledger.findFirstOrThrow({ where: { tenantId: w.co.id, code: 'BANK' } })).id;
    const item = await w.t.prisma.openItem.findFirstOrThrow({ where: { tenantId: w.co.id, docType: 'dis.invoice', docId: inv.id } });
    const rc = await w.api(w.maker).post('/accounts/receipts', { docDate: '2026-08-10', partyId: w.customer, ledgerId: bank, amount: 1000, mode: 'NEFT', bankDetails: { instrumentNo: 'UTR-SAMPLE-6', bankName: 'Sample Bank' }, allocations: [{ openItemId: item.id, amount: 1000 }] });
    expect(rc.status).toBe(201);
    await w.approve('/accounts/receipts', rc.body);
    // Two receipts wait for approval.
    for (let i = 0; i < 2; i++) { const d = await w.api(w.maker).post('/accounts/receipts', { docDate: '2026-08-11', partyId: w.customer, ledgerId: bank, amount: 10, mode: 'NEFT', bankDetails: { instrumentNo: `UTR-${i}`, bankName: 'Sample Bank' }, allocations: [] }); await w.act(w.maker, '/accounts/receipts', d.body, 'submit'); }
  });
  afterAll(() => w.t.close());

  it('sales, collections, receivables and approvals of the period and year', async () => {
    const v = await view(owner, '?from=2026-07-01&to=2026-08-31');
    expect(v.scope).toMatchObject({ fyCode: '2627', from: '2026-07-01', to: '2026-08-31', allBranches: false, branches: ['HO'] });
    expect(v.sales).toMatchObject({ net: 2250, tax: 405, total: 2655, invoices: 1 });
    expect(v.collections).toMatchObject({ amount: 1000, receipts: 1 });
    expect(v.months).toEqual([{ month: '2026-07', sales: 2250, collections: 0 }, { month: '2026-08', sales: 0, collections: 1000 }]);
    expect(v.receivables.outstanding).toBe(1655);
    expect(v.receivables.buckets.reduce((s: number, b: Doc) => s + b.amount, 0)).toBe(1655);
    expect(v.approvals.types).toEqual([expect.objectContaining({ docType: 'acc.receipt', count: 2, drill: { path: '/accounts/receipts?status=SB', permission: 'acc.receipt.view' } })]);
    expect((await view(owner, '?from=2026-08-01&to=2026-08-31')).sales.invoices).toBe(0);
  });

  it('each tile opens a report with the same figure', async () => {
    const v = await view(owner, '?from=2026-07-01&to=2026-08-31');
    const open = async (drill: { path: string }, api: string) => { const r = await w.api(owner).get(`${api}${drill.path.includes('?') ? drill.path.slice(drill.path.indexOf('?')) : ''}`); expect([api, r.status]).toEqual([api, 200]); return r.body; };
    expect((await open(v.sales.drill, '/dispatch/invoices')).total).toBe(v.sales.invoices);
    expect((await open(v.collections.drill, '/accounts/receipts')).total).toBe(v.collections.receipts);
    expect((await open(v.receivables.drill, '/accounts/receivables')).summary.outstanding).toBe(v.receivables.outstanding);
    expect((await open(v.stock.drill, '/stores/stock/valuation')).total).toBe(v.stock.items);
    expect((await open(v.shortage.drill, '/purchase/shortage')).summary.shortLines).toBeGreaterThanOrEqual(v.shortage.items);
    expect((await open(v.production.drill, '/production/orders')).total).toBe(v.production.orders);
    expect((await open(v.warranty.drill, '/service/requests')).total).toBe(v.warranty.claims);
    await open(v.wip.drill, '/stores/wip');
    // To read only: the Owner does not create what it can open.
    expect((await w.api(owner).post('/accounts/receipts', {})).status).toBe(403);
  });

  it('branch and year scope: another branch and year are empty; all branches add up; dates stay in the year', async () => {
    expect((await view(owner, '', 'WK')).sales.net).toBe(0);
    expect((await view(owner, '', 'HO', '2526')).sales.net).toBe(0);
    const all = await view(owner, '?allBranches=true', 'WK');
    expect(all.scope.branches).toEqual(['HO', 'WK']);
    expect(all.sales.net).toBe(2250);
    expect((await w.api(owner).get(`${PATH}?from=2025-05-01`)).body.code).toBe('DATE_OUTSIDE_YEAR');
    // A user of one branch never sees the other, also when asking for all.
    const one = await makeUser(w.t.prisma, w.co.id, [w.co.roles.owner], 'wkowner', [(await w.t.prisma.branch.findFirstOrThrow({ where: { tenantId: w.co.id, code: 'WK' } })).id]);
    const token = (await signIn(w.t, w.co.code, one)).accessToken;
    expect((await view(token, '?allBranches=true', 'WK')).sales.net).toBe(0);
    expect((await w.api(token, 'HO').get(PATH)).status).toBe(403);
  });

  it('rights, hidden costs, own parties and tenant isolation', async () => {
    expect((await w.api(await w.seeded('stores')).get(PATH)).status).toBe(403);
    expect((await view()).stock.value).toBeDefined();
    const blind = await makeUser(w.t.prisma, w.co.id, [await makeRole(w.t.prisma, w.co.id, ['rpt.management.view', 'rpt.management.export'], { hidden: ['purchase_rate'] })], 'blind');
    const token = (await signIn(w.t, w.co.code, blind)).accessToken;
    const v = await view(token);
    expect([v.stock.value, v.wip.value, v.stock.items]).toEqual([undefined, undefined, expect.any(Number)]);
    const own = await makeRole(w.t.prisma, w.co.id, ['rpt.management.view']);
    await w.t.prisma.role.update({ where: { id: own }, data: { ownPartiesOnly: true } });
    const seller = (await signIn(w.t, w.co.code, await makeUser(w.t.prisma, w.co.id, [own], 'seller'))).accessToken;
    expect((await w.api(seller).get(PATH)).body.code).toBe('OWN_PARTIES_ONLY');
    const other = (await w.api(await otherCompany(w, 'Other Manage Co')).get(PATH)).body;
    expect([other.sales.net, other.receivables.outstanding, other.approvals.total]).toEqual([0, 0, 0]);
    expect((await w.api(owner).get(`${PATH}/export`)).status).toBe(200);
    expect(await w.t.prisma.auditLog.count({ where: { tenantId: w.co.id, entity: 'management-view', action: 'EXPORT' } })).toBe(1);
  });
});
