import { aftersalesWorld, Doc, expectDocumentRules, World } from './aftersales-setup';

/**
 * Phase 5 slice 5c: Repair Job Card. The machine comes in on a repair GRN and stays on QC hold; warranty and
 * chargeable repairs; parts leave stock when the work is done; a chargeable repair (and a chargeable service visit)
 * is billed by an order on the service series; the machine goes back on a repair-return challan; document rules.
 */
describe('Repair Job Card (e2e)', () => {
  let w: World;
  const RJ = '/service/repairs';
  const now = new Date().toISOString().slice(0, 10);
  const stock = async (itemId: string, stockType: string) => {
    const s = await w.t.prisma.stockLedger.aggregate({ where: { tenantId: w.co.id, itemId, stockType }, _sum: { qtyIn: true, qtyOut: true } });
    return Number(s._sum.qtyIn ?? 0) - Number(s._sum.qtyOut ?? 0);
  };
  /** The customer's machine received by Stores on an authorised repair GRN. */
  const repairGrn = async (itemId = w.pump): Promise<{ id: string; lineId: string }> => {
    const g = await w.api(w.maker).post('/stores/grn', { docDate: '2026-09-01', voucher: 'REP', vendorId: w.customer, godownId: w.godownId, refNo: 'Sample note', lines: [{ itemId, receivedQty: 1 }] });
    if (g.status !== 201) throw new Error(JSON.stringify(g.body));
    const a = await w.approve('/stores/grn', g.body);
    return { id: a.id, lineId: a.lines[0].id };
  };
  const body = (grnLineId: string, over: object = {}) => ({ docDate: '2026-09-02', grnLineId, repairType: 'CHARGEABLE', fault: 'Sample pump does not start', lines: [{ itemId: w.valve, qty: 2, rate: 250 }, { itemId: w.labour, qty: 1, rate: 500 }], ...over });
  const work = (over: object = {}) => ({ result: 'REPAIRED', testReport: 'Runs at rated load', repairedById: w.makerId, repairedOn: '2026-09-03', testedById: w.checkerId, testedOn: '2026-09-03', ...over });
  const sendBack = async (d: Doc): Promise<Doc> => {
    const r = await w.act(w.maker, RJ, d, 'return');
    const c = (await w.api(w.maker).get(`/dispatch/challans/${r.challans[0].id}`)).body;
    expect(c).toMatchObject({ challanType: 'REPAIR_RETURN', status: 'DR' });
    await w.approve('/dispatch/challans', c);
    return (await w.api(w.maker).get(`${RJ}/${d.id}`)).body;
  };

  beforeAll(async () => {
    w = await aftersalesWorld('Repair Co');
    await w.sale([{ itemId: w.pump, qty: 2, listRate: 1000 }], { [w.pump]: ['RPR-1', 'RPR-2'] });
  });
  afterAll(() => w.t.close());

  it('the machine waits on a repair GRN: on QC hold, off the QC list, and offered to one job card only', async () => {
    const g = await repairGrn();
    expect(await stock(w.pump, 'QC_HOLD')).toBe(1);
    expect((await w.api(w.maker).get(`${RJ}/pending-grns`)).body.items.map((x: Doc) => x.id)).toContain(g.lineId);
    const qc = await w.api(w.maker).post('/quality/inward', { docDate: '2026-09-02', grnId: g.id, lines: [{ grnLineId: g.lineId, acceptedQty: 1, rejectedQty: 0 }] });
    expect(qc.body.code).toBe('REPAIR_GRN');
    const d = await w.api(w.maker).post(RJ, body(g.lineId));
    expect(d.status).toBe(201);
    expect(d.body).toMatchObject({ docNo: expect.stringMatching(/\/RJC\/\d{5}\/2627$/), totalCharges: '1000', warrantyStatus: 'UNKNOWN', lines: [{ isService: false }, { isService: true }] });
    expect((await w.api(w.maker).post(RJ, body(g.lineId))).body.code).toBe('QTY_ABOVE_GRN');
    const grn = (await w.api(w.maker).get(`/stores/grn/${g.id}`)).body;
    expect((await w.api(w.maker).post(`/stores/grn/${g.id}/cancel`, { rowVersion: grn.rowVersion, reason: 'x' })).body.code).toBe('GRN_ON_JOB_CARD');
    const rejected = await expectDocumentRules(w, RJ, d.body, body(g.lineId));
    await w.act(w.maker, RJ, rejected, 'cancel', { reason: 'Sample: customer took it back' });
  });

  it('chargeable: parts leave stock when done, the order is invoiced on the service series, the machine goes back, then it closes', async () => {
    const g = (await w.api(w.maker).get(`${RJ}/pending-grns`)).body.items[0];
    const valves = await stock(w.valve, 'FRESH');
    let d = await w.approve(RJ, (await w.api(w.maker).post(RJ, body(g.id))).body);
    expect(d.status).toBe('AU');
    expect((await w.api(w.maker).post(`${RJ}/${d.id}/bill`, { rowVersion: d.rowVersion })).body.code).toBe('INVALID_STATUS');
    d = await w.act(w.maker, RJ, d, 'done', work());
    expect(d).toMatchObject({ status: 'RD', result: 'REPAIRED', billable: true });
    expect(await stock(w.valve, 'FRESH')).toBe(valves - 2);
    expect((await w.api(w.maker).post(`${RJ}/${d.id}/cancel`, { rowVersion: d.rowVersion, reason: 'x' })).body.code).toBe('INVALID_STATUS');

    d = await w.act(w.maker, RJ, d, 'bill');
    expect((await w.api(w.maker).post(`${RJ}/${d.id}/bill`, { rowVersion: d.rowVersion })).body.code).toBe('NOT_BILLABLE');
    d = await sendBack(d);
    expect(await stock(w.pump, 'QC_HOLD')).toBe(0);
    expect((await w.api(w.maker).post(`${RJ}/${d.id}/close`, { rowVersion: d.rowVersion, closingRemarks: 'Done', closedOn: now })).body.code).toBe('CLOSE_REFUSED');

    const inv = await w.invoiceOrder(d.order.id, { invoiceType: 'GST_SERVICE' });
    expect(inv.docNo).toMatch(/^SINV\/2627\//);
    expect(Number(inv.invoiceTotal)).toBe(1180);
    expect(await stock(w.valve, 'FRESH')).toBe(valves - 2); // the service invoice moves no stock again
    const open = await w.t.prisma.openItem.findFirstOrThrow({ where: { tenantId: w.co.id, docId: inv.id } });
    expect(Number(open.amount)).toBe(1180);
    d = (await w.api(w.maker).get(`${RJ}/${d.id}`)).body;
    d = await w.act(w.maker, RJ, d, 'close', { closingRemarks: 'Returned and billed', closedOn: now });
    expect(d.status).toBe('CL');
  });

  it('warranty: needs the machine in warranty, is never billed, and closes without an invoice', async () => {
    const g = await repairGrn();
    const serialId = await w.serialId('RPR-1');
    expect((await w.api(w.maker).post(RJ, body(g.lineId, { repairType: 'WARRANTY' }))).body.code).toBe('OUT_OF_WARRANTY');
    let d = await w.approve(RJ, (await w.api(w.maker).post(RJ, body(g.lineId, { repairType: 'WARRANTY', serialId }))).body);
    expect(d).toMatchObject({ warrantyStatus: 'IN_WARRANTY', serial: { serialNo: 'RPR-1' } });
    d = await w.act(w.maker, RJ, d, 'done', work());
    expect((await w.api(w.maker).post(`${RJ}/${d.id}/bill`, { rowVersion: d.rowVersion })).body.code).toBe('NOT_BILLABLE');
    d = await sendBack(d);
    d = await w.act(w.maker, RJ, d, 'close', { closingRemarks: 'Repaired under warranty', closedOn: now });
    expect(d).toMatchObject({ status: 'CL', order: null });
  });

  it('a change of a running job card is approved again; a machine that cannot be repaired takes no parts and carries no charges', async () => {
    const g = await repairGrn();
    const valves = await stock(w.valve, 'FRESH');
    let d = await w.approve(RJ, (await w.api(w.maker).post(RJ, body(g.lineId))).body);
    const changed = await w.api(w.maker).put(`${RJ}/${d.id}`, { ...body(g.lineId, { lines: [{ itemId: w.valve, qty: 4, rate: 250 }] }), rowVersion: d.rowVersion });
    expect(changed.body).toMatchObject({ status: 'DR', authByName: null });
    d = await w.act(w.maker, RJ, await w.approve(RJ, changed.body), 'done', work({ result: 'NOT_REPAIRABLE', testReport: 'Casing cracked' }));
    expect(d).toMatchObject({ billable: false, totalCharges: '0', lines: [] });
    expect(await stock(w.valve, 'FRESH')).toBe(valves);
  });

  it('a closed, chargeable service request is billed under a service item, once', async () => {
    const SR = '/service/requests';
    const made = await w.api(w.maker).post(SR, {
      docDate: '2026-09-01', partyId: w.customer, itemId: w.pump, serviceType: 'CHARGEABLE', serviceNature: 'BREAKDOWN', complaint: 'Sample visit', serviceById: w.makerId, perDayCharges: 1000, travelCharges: 200,
      visits: [{ fromDate: '2026-09-02', toDate: '2026-09-03', status: 'DONE' }],
    });
    let d = await w.approve(SR, made.body);
    expect((await w.api(w.maker).post(`${SR}/${d.id}/bill`, { rowVersion: d.rowVersion, itemId: w.labour })).body.code).toBe('NOT_BILLABLE');
    d = await w.act(w.maker, SR, d, 'close', { closingRemarks: 'Visited', closedOn: now });
    expect((await w.api(w.maker).post(`${SR}/${d.id}/bill`, { rowVersion: d.rowVersion, itemId: w.valve })).body.code).toBe('SERVICE_ITEM_REQUIRED');
    d = await w.act(w.maker, SR, d, 'bill', { itemId: w.labour });
    const order = await w.t.prisma.order.findUniqueOrThrow({ where: { id: d.order.id } });
    expect([order.orderType, Number(order.taxableTotal)]).toEqual(['BUS_SUP', 2200]);
    expect((await w.api(w.maker).post(`${SR}/${d.id}/bill`, { rowVersion: d.rowVersion, itemId: w.labour })).body.code).toBe('NOT_BILLABLE');
  });

  it('permissions: Service works job cards without approving; Stores reads them; Sales has no access', async () => {
    const g = await repairGrn();
    const service = await w.seeded('service');
    const d = await w.api(service).post(RJ, body(g.lineId));
    expect(d.status).toBe(201);
    const s = await w.act(service, RJ, d.body, 'submit');
    expect((await w.api(service).post(`${RJ}/${s.id}/approve`, { rowVersion: s.rowVersion })).status).toBe(403);
    const stores = await w.seeded('stores');
    expect((await w.api(stores).get(`${RJ}/${s.id}`)).status).toBe(200);
    expect((await w.api(stores).post(RJ, body(g.lineId))).status).toBe(403);
    expect((await w.api(await w.seeded('sales')).get(RJ)).status).toBe(403);
  });
});
