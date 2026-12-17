import { aftersalesWorld, Doc, otherCompany, World } from './aftersales-setup';

/**
 * Order Report and Invoice Report (Phase 6): one order invoiced in full (2 pumps at 1000) and one still in hand (3 pumps
 * at 1000 and 4 valves at 250). The views agree with each other and with the totals; the keys, the company, the branch and
 * the year are checked; the exports are audited.
 */
describe('Order Report and Invoice Report (e2e)', () => {
  let w: World;
  let inv: Doc;
  let open: Doc;
  const get = async (token: string, path: string, branch?: string, fy?: string) => w.api(token, branch, fy).get(path);
  const rows = async (path: string): Promise<{ items: Doc[]; total: number; summary: { totals: Record<string, number>; regions: string[]; industries: string[] } }> => {
    const r = await get(w.maker, path);
    expect([r.status, r.body.code]).toEqual([200, undefined]);
    return r.body;
  };

  beforeAll(async () => {
    w = await aftersalesWorld('Reports Co');
    await w.t.prisma.party.update({ where: { id: w.customer }, data: { region: { create: { tenantId: w.co.id, name: 'West' } }, industry: { create: { tenantId: w.co.id, name: 'Foundry' } } } });
    inv = await w.sale([{ itemId: w.pump, qty: 2, listRate: 1000 }]);
    const o = await w.api(w.maker).post('/orders', { docDate: '2026-08-03', deliveryDate: '2026-08-20', partyId: w.other, poNo: 'PO-REP-1', poDate: '2026-08-01', orderType: 'PR_STD', lines: [{ itemId: w.pump, qty: 3, listRate: 1000 }, { itemId: w.valve, qty: 4, listRate: 250 }] });
    expect(o.status).toBe(201);
    open = await w.act(w.checker, '/orders', o.body, 'approve');
  });
  afterAll(() => w.t.close());

  it('order booking: every order with its value and what was invoiced; totals cover all pages', async () => {
    const r = await rows('/reports/orders?pageSize=1');
    expect(r).toMatchObject({ total: 2, summary: { totals: { value: 6000, invoiced: 2000, qty: 9 } } });
    expect(r.items).toHaveLength(1);
    expect(r.summary.regions).toEqual(['Gujarat', 'West']);
    const all = await rows('/reports/orders?view=booking');
    expect(all.items.find((x) => x.id === inv.orderId)).toMatchObject({ region: 'West', value: 2000, invoiced: 2000, invoiceNos: inv.docNo });
    expect(all.items.find((x) => x.id === open.id)).toMatchObject({ region: 'Gujarat', value: 4000, invoiced: 0 });
    expect((await rows('/reports/orders?month=2026-08')).items.map((x) => x.id)).toEqual([open.id]);
    expect((await rows('/reports/orders?region=West')).items.map((x) => x.id)).toEqual([inv.orderId]);
    expect((await get(w.maker, '/reports/orders?from=2026-08-02&to=2026-08-01')).body.code).toBe('INVALID_DATES');
  });

  it('by month and region: each figure opens the list behind it', async () => {
    const regions = (await rows('/reports/orders?view=region')).items;
    expect(regions.map((r) => [r.region, r.orders, r.value, r.invoiced, r.pendingValue])).toEqual([['Gujarat', 1, 4000, 0, 4000], ['West', 1, 2000, 2000, 0]]);
    expect((await rows(`/reports/orders?${new URLSearchParams(regions[0].drill)}`)).summary.totals.value).toBe(4000);
    expect((await rows('/reports/orders?view=month')).items.map((r) => [r.month, r.orders])).toEqual([['2026-07', 1], ['2026-08', 1]]);
  });

  it('orders in hand, pending summary, pending lines, stock and BOM: only what is still to deliver', async () => {
    expect((await rows('/reports/orders?view=in-hand')).items).toEqual([expect.objectContaining({ id: open.id, pendingQty: 7, pendingValue: 4000 })]);
    expect((await rows('/reports/orders?view=summary')).items).toEqual([expect.objectContaining({ id: w.other, orders: 1, lines: 2, pendingQty: 7, pendingValue: 4000, deliveryDate: '2026-08-20' })]);
    const lines = (await rows('/reports/orders?view=lines')).items;
    expect(lines.map((l) => [l.itemCode, l.qty, l.invoicedQty, l.pendingQty, l.pendingValue])).toEqual([['AS-PUMP', 3, 0, 3, 3000], ['AS-VALVE', 4, 0, 4, 1000]]);
    const stock = (await rows('/reports/orders?view=stock')).items;
    expect(stock.find((s) => s.itemCode === 'AS-VALVE')).toMatchObject({ orders: 1, pendingQty: 4, stockQty: 0, shortQty: 4, drill: { view: 'lines', itemId: w.valve } });
    expect((await rows(`/reports/orders?view=lines&itemId=${w.valve}`)).total).toBe(1);
    expect((await rows('/reports/orders?view=bom-po')).items[0]).toMatchObject({ bom: 'No BOM', prodOrders: '', purchaseOrders: '' });
  });

  it('the invoice report: the list, industry, region, dispatch, production and the orders waiting for an invoice', async () => {
    const list = await rows('/reports/invoices');
    expect(list).toMatchObject({ total: 1, summary: { totals: { value: 2000, tax: 360, total: 2360, qty: 2 }, industries: ['Foundry', 'Not set'] } });
    expect(list.items[0]).toMatchObject({ id: inv.id, docNo: inv.docNo, region: 'West', industry: 'Foundry' });
    expect((await rows('/reports/invoices?view=industry')).items).toEqual([expect.objectContaining({ industry: 'Foundry', invoices: 1, total: 2360, drill: { view: 'list', industry: 'Foundry' } })]);
    expect((await rows('/reports/invoices?view=region')).items[0]).toMatchObject({ region: 'West', value: 2000 });
    expect((await rows('/reports/invoices?industry=Not%20set')).total).toBe(0);
    expect((await rows('/reports/invoices?view=dispatch')).items[0]).toMatchObject({ docNo: inv.docNo, qty: 2 });
    expect((await rows('/reports/invoices?view=production')).items).toEqual([expect.objectContaining({ itemCode: 'AS-PUMP', qty: 2, madeQty: 0 })]);
    expect((await rows('/reports/invoices?view=pending')).items).toEqual([expect.objectContaining({ id: open.id, pendingQty: 7, pendingValue: 4000 })]);
  });

  it('keys, company, branch and year', async () => {
    const control = await w.seeded('order_control');
    const billing = await w.seeded('billing');
    expect([(await get(control, '/reports/orders')).status, (await get(control, '/reports/invoices')).status]).toEqual([200, 403]);
    expect([(await get(billing, '/reports/orders')).status, (await get(billing, '/reports/invoices')).status]).toEqual([403, 200]);
    const foreign = await otherCompany(w, 'Other Reports Co');
    for (const p of ['/reports/orders', '/reports/orders?view=lines', '/reports/invoices', '/reports/invoices?view=pending']) {
      expect((await get(foreign, p)).body.total).toBe(0);
      expect((await get(w.maker, p, 'WK')).body.total).toBe(0);
      expect((await get(w.maker, p, 'HO', '2526')).body.total).toBe(0);
    }
    expect((await get(w.maker, '/reports/orders?allBranches=true', 'WK')).body.total).toBe(2);
    expect((await get(w.maker, '/reports/orders?view=other')).status).toBe(400);
  });

  it('exports what is shown, to Excel and PDF, audited', async () => {
    for (const p of ['/reports/orders/export?view=region', '/reports/invoices/export?view=list']) {
      expect((await get(w.maker, p)).headers['content-type']).toContain('spreadsheetml');
      expect((await get(w.maker, `${p}&format=pdf`)).headers['content-type']).toContain('application/pdf');
    }
    expect(await w.t.prisma.auditLog.count({ where: { tenantId: w.co.id, action: 'EXPORT', entity: { in: ['order-report-region', 'invoice-report-list'] } } })).toBe(4);
    expect((await get(await w.withKeys(['rpt.order.view'], 'Reads orders'), '/reports/orders/export')).status).toBe(403);
  });
});
