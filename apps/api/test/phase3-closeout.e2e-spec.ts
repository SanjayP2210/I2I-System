import { StockMove, valuate } from '@erp/shared';
import { bearer, createTestApp, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Phase 3 "done when" (14_BUILD_PLAN): one run through the whole stores chain, through the API only: minimum stock
 * level (Min/Max report) to indent, purchase order, GRN on QC hold, QC accept and reject, returnable gate pass out and
 * its return GRN with QC, job card, requisition, issue, production return of the finished item with scrap, Issue
 * Return All, a failed daily inspection on the job card. Then the stock ledger totals, the Stock Statement, the Stock
 * Valuation report, Stock in WIP, Item Consumption and the job card's material cost must all agree. Sample data only.
 */
describe('Phase 3 close-out: indent to production return (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let maker: string;
  let checker: string;
  let gear: string;
  let mixer: string;
  let scrapItem: string;
  let vendor: string;
  let jobWorker: string;
  let main: string;
  let rej: string;
  let prodOrderId: string;
  let jc: Doc;

  type Doc = { id: string; rowVersion: number; [k: string]: any };
  const H = (token: string) => ({ ...bearer(token), 'X-Branch': 'HO', 'X-FY': '2627' });
  const get = async (p: string, token = maker) => { const r = await t.http().get(`/api/v1${p}`).set(H(token)); expect([p, r.status]).toEqual([p, 200]); return r.body; };
  const post = async (p: string, b: object, token = maker, status = [200, 201]) => {
    const r = await t.http().post(`/api/v1${p}`).set(H(token)).send(b);
    if (!status.includes(r.status)) throw new Error(`${p}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  /** Submit as the maker, approve as the checker (maker-checker), until authorised. */
  const authorise = async (path: string, d: Doc): Promise<Doc> => {
    let cur = await post(`${path}/${d.id}/submit`, { rowVersion: d.rowVersion });
    for (let i = 0; i < 3 && cur.status === 'SB'; i++) cur = await post(`${path}/${d.id}/approve`, { rowVersion: cur.rowVersion }, checker);
    expect([path, cur.status]).toEqual([path, 'AU']);
    return cur;
  };
  const ledger = async (itemId: string) => (await t.prisma.stockLedger.findMany({
    where: { tenantId: co.id, branchId: co.branchId, itemId }, orderBy: [{ txnDate: 'asc' }, { seq: 'asc' }],
    select: { id: true, qtyIn: true, qtyOut: true, rate: true, value: true, reversesId: true, stockType: true, voucherType: { select: { code: true } } },
  })).map((r) => ({ id: r.id, qtyIn: Number(r.qtyIn), qtyOut: Number(r.qtyOut), rate: Number(r.rate), value: Number(r.value), reversesId: r.reversesId, stockType: r.stockType, voucher: r.voucherType.code }));
  const net = (rows: { qtyIn: number; qtyOut: number }[]) => Math.round(rows.reduce((s, r) => s + r.qtyIn - r.qtyOut, 0) * 1e4) / 1e4;

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Closeout Co');
    await t.prisma.tenant.update({ where: { id: co.id }, data: { settings: { stockValuation: 'FIFO', allowNegativeStock: false } } });
    const gujarat = (await t.prisma.state.findFirstOrThrow({ where: { tenantId: co.id, gstStateCode: '24' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { stateId: gujarat } });
    maker = (await signIn(t, co.code, co.admin)).accessToken;
    checker = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.adminRoleId], 'checker'))).accessToken;
    vendor = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'V-GEAR', name: 'Sample Gear Works', type: 'VENDOR', stateId: gujarat, gstin: '24AAACS3333C1Z3' } })).id;
    jobWorker = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'V-HEAT', name: 'Sample Heat Treaters', type: 'VENDOR', stateId: gujarat } })).id;
    const buyer = (await t.prisma.party.create({ data: { tenantId: co.id, code: 'C-MIX', name: 'Sample Mixer Buyer', type: 'CUSTOMER', stateId: gujarat } })).id;
    const tax18 = await t.prisma.tax.findFirstOrThrow({ where: { tenantId: co.id, rate: 18 } });
    const hsn = await t.prisma.hsn.create({ data: { tenantId: co.id, code: '84834000', description: 'Sample gears', taxId: tax18.id } });
    await t.prisma.hsnRate.create({ data: { tenantId: co.id, hsnId: hsn.id, taxId: tax18.id, effectiveFrom: new Date('2025-01-01') } });
    const item = async (code: string, name: string) => (await t.prisma.item.create({ data: { tenantId: co.id, code, name, uomId: co.uomId, hsnId: hsn.id, itemGroup: 'CLOSEOUT' } })).id;
    gear = await item('CO-GEAR', 'Sample Spur Gear');
    mixer = await item('CO-MIX', 'Sample Mixer Model C');
    scrapItem = await item('CO-SCRAP', 'Sample Steel Turnings');
    main = (await t.prisma.godown.create({ data: { tenantId: co.id, branchId: co.branchId, code: 'CO-MAIN', name: 'Sample Main Store' } })).id;
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { godownDefaultId: main } });
    const bin = (await t.prisma.locationType.findFirstOrThrow({ where: { tenantId: co.id, code: 'BIN' } })).id;
    rej = (await t.prisma.location.create({ data: { tenantId: co.id, godownId: main, locationTypeId: bin, code: 'REJ', name: 'Sample Rejected Bay', isRejected: true } })).id;
    // The sales side is Phase 2 (closed): an authorised order for 2 mixers, 4 gears each, and its authorised production order.
    const order = await t.prisma.order.create({
      data: {
        tenantId: co.id, branchId: co.branchId, fyCode: '2627', docNo: `${co.code}/HO/OP/00001/2627`, docDate: new Date('2026-07-01'), partyId: buyer, status: 'A',
        lines: { create: [{ tenantId: co.id, seq: 1, itemId: mixer, uomId: co.uomId, hsnId: hsn.id, gstRate: 18, qty: 2, listRate: 50000, rate: 50000, amount: 100000 }] },
        orderBom: { create: { tenantId: co.id, lines: { create: [{ tenantId: co.id, seq: 1, productItemId: mixer, itemId: gear, qty: 4, uomId: co.uomId }] } } },
      },
    });
    prodOrderId = (await t.prisma.prodOrder.create({
      data: { tenantId: co.id, branchId: co.branchId, fyCode: '2627', docNo: `${co.code}/HO/PROD/00001/2627`, docDate: new Date('2026-07-02'), orderId: order.id, itemId: mixer, uomId: co.uomId, qty: 2, status: 'AU' },
    })).id;
  });
  afterAll(() => t.close());

  it('runs the whole chain and every stock figure agrees', async () => {
    // 1. Minimum stock level; the Min/Max report shows the gear below minimum and raises the indent.
    await post('/purchase/stock-levels', { itemId: gear, godownId: main, minQty: 10, maxQty: 20 });
    const mm = await get(`/stores/stock/min-max?itemId=${gear}`);
    expect(mm.items[0]).toMatchObject({ status: 'BELOW_MIN', stock: 0, suggestedQty: 20, indentKey: `MIN:${gear}` });
    const raised = await post('/purchase/shortage/indents', { lines: [{ key: mm.items[0].indentKey }] });
    const indent = await authorise('/purchase/indents', await get(`/purchase/indents/${raised.indents[0].id}`));
    expect((await get(`/stores/stock/min-max?itemId=${gear}`)).items[0]).toMatchObject({ onIndent: 20, suggestedQty: 0 });

    // 2. Purchase order from the indent at the approved vendor price.
    const price = await post('/masters/vendor-prices', { vendorId: vendor, itemId: gear, rate: 100, validFrom: '2026-04-01' });
    if (price.approvalStatus !== 'APPROVED') await post(`/masters/vendor-prices/${price.id}/approve`, { rowVersion: price.rowVersion }, checker);
    const made = await post('/purchase/orders/from-indents', { docDate: '2026-07-05', lines: [{ indentLineId: indent.lines[0].id }] });
    const po = await authorise('/purchase/orders', await get(`/purchase/orders/${made.orders[0].id}`));
    expect(po.lines[0]).toMatchObject({ itemId: gear, qty: '20', rate: '100' });

    // 3. GRN against the PO: 20 gears on QC hold.
    const grn = await authorise('/stores/grn', await post('/stores/grn', {
      docDate: '2026-07-10', voucher: 'GRN', vendorId: vendor, godownId: main, refNo: 'INV-S-501', lines: [{ itemId: gear, receivedQty: 20, poLineId: po.lines[0].id }],
    }));
    expect((await ledger(gear)).filter((r) => r.stockType === 'QC_HOLD').reduce((s, r) => s + r.qtyIn - r.qtyOut, 0)).toBe(20);

    // 4. QC: 18 accepted to fresh stock, 2 rejected to the rejected bay.
    // DIM is one of the standard rejection reasons every company gets (3e migration and provisioning).
    const reason = await t.prisma.rejectionReason.findFirstOrThrow({ where: { tenantId: co.id, code: 'DIM' } });
    await authorise('/quality/inward', await post('/quality/inward', {
      docDate: '2026-07-11', grnId: grn.id, rejectedLocationId: rej, lines: [{ grnLineId: grn.lines[0].id, acceptedQty: 18, rejectedQty: 2, rejectionReasonId: reason.id }],
    }));

    // 5. Returnable gate pass: 2 gears out for heat treatment, back on a return GRN, through QC again.
    const gp = await authorise('/stores/gate-passes', await post('/stores/gate-passes', {
      kind: 'RGP', docDate: '2026-07-12', expectedReturnDate: '2026-07-20', partyId: jobWorker, godownId: main, purpose: 'Heat treatment', lines: [{ itemId: gear, qty: 2 }],
    }));
    const back = await authorise('/stores/grn', await post('/stores/grn', {
      docDate: '2026-07-15', voucher: 'GRG', vendorId: jobWorker, godownId: main, refNo: 'DC-H-11', lines: [{ itemId: gear, receivedQty: 2, gatePassLineId: gp.lines[0].id }],
    }));
    await authorise('/quality/inward', await post('/quality/inward', { docDate: '2026-07-16', grnId: back.id, lines: [{ grnLineId: back.lines[0].id, acceptedQty: 2, rejectedQty: 0 }] }));

    // 6. Job card for the production order: 8 gears from the order BOM.
    jc = await authorise('/production/job-cards', await post('/production/job-cards', {
      docDate: '2026-07-20', prodOrderId, qty: 2, godownId: main, processes: [{ process: 'Assembly', startAt: '2026-07-21T09:00:00Z', endAt: '2026-07-21T13:00:00Z', costRate: 250 }],
    }));
    expect(jc.materials.map((m: Doc) => [m.itemId, Number(m.requiredQty)])).toEqual([[gear, 8]]);

    // 7. Requisition from the job card, its Issue button, the issue posted.
    let req = await post('/stores/requisitions', { docDate: '2026-07-21', jobCardId: jc.id, godownId: main, lines: [{ itemId: gear, qty: 8 }] });
    req = await post(`/stores/requisitions/${req.id}/submit`, { rowVersion: req.rowVersion });
    req = await post(`/stores/requisitions/${req.id}/issue`, { rowVersion: req.rowVersion });
    // The Issue button makes a draft dated today; the storekeeper dates it to the day the material went out, as here.
    const draft = await get(`/stores/issues/${req.issues[0].id}`);
    const dated = await t.http().put(`/api/v1/stores/issues/${draft.id}`).set(H(maker)).send({
      docDate: '2026-07-21', godownId: main, requisitionId: req.id, jobCardId: jc.id, rowVersion: draft.rowVersion,
      lines: draft.lines.map((l: Doc) => ({ itemId: l.itemId, qty: Number(l.qty), requisitionLineId: l.requisitionLineId })),
    });
    expect([dated.status, dated.body.code]).toEqual([200, undefined]);
    const issue = await authorise('/stores/issues', dated.body);
    expect(issue.lines[0]).toMatchObject({ itemId: gear, qty: '8' });

    // 8. Production return: 1 mixer made (uses 4 gears), 1 gear scrapped as turnings.
    await authorise('/stores/issue-returns', await post('/stores/issue-returns', {
      kind: 'PR', docDate: '2026-07-25', jobCardId: jc.id, godownId: main,
      lines: [{ purpose: 'FINISHED', qty: 1 }, { purpose: 'SCRAP', itemId: scrapItem, qty: 0.5, rate: 20, scrapOfItemId: gear, scrapOfQty: 1 }],
    }));
    const wipBefore = (await get(`/stores/wip?jobCardId=${jc.id}`)).items;
    expect(wipBefore.map((w: Doc) => [w.itemId, w.issued, w.returned, w.scrapped, w.consumed, w.wip])).toEqual([[gear, 8, 0, 1, 5, 3]]);

    // A failed daily inspection made for the job card shows on it.
    const di = await post('/quality/daily-inspections', {
      docDate: '2026-07-25', shift: 'GENERAL', subject: 'ITEM', itemId: mixer, jobCardId: jc.id, qty: 1,
      lines: [{ parameter: 'Gear backlash', specification: '0.10-0.20 mm', value: '0.31', result: 'FAIL' }],
    });
    expect(di).toMatchObject({ result: 'FAIL', prodOrderId });
    expect((await get(`/production/job-cards/${jc.id}`)).inspections.map((i: Doc) => [i.docNo, i.lines[0].parameter])).toEqual([[di.docNo, 'Gear backlash']]);

    // 9. Issue Return All: the 3 gears still in WIP come back on a draft issue return.
    const all = await post('/stores/issue-returns/return-all', { jobCardId: jc.id, docDate: '2026-07-26' });
    expect(all.returns).toHaveLength(1);
    const ir = await get(`/stores/issue-returns/${all.returns[0].id}`);
    expect(ir).toMatchObject({ kind: 'IR', status: 'DR', issueId: issue.id });
    expect(ir.lines.map((l: Doc) => [l.itemId, Number(l.qty)])).toEqual([[gear, 3]]);
    const again = await t.http().post('/api/v1/stores/issue-returns/return-all').set(H(maker)).send({ jobCardId: jc.id });
    expect(again.body.code).toBe('NOTHING_TO_RETURN'); // the draft already holds what the issue can take back
    await authorise('/stores/issue-returns', ir);

    // ---- Everything agrees.
    const gearRows = await ledger(gear);
    const fresh = net(gearRows.filter((r) => r.stockType === 'FRESH'));
    // 18 accepted - 2 out on the gate pass + 2 back - 8 issued + 3 returned = 13 fresh; 2 rejected; nothing on QC hold.
    expect([fresh, net(gearRows.filter((r) => r.stockType === 'REJECTED')), net(gearRows.filter((r) => r.stockType === 'QC_HOLD'))]).toEqual([13, 2, 0]);

    const statement = await get('/stores/stock-statement?pageSize=100');
    const valuation = await get('/stores/stock/valuation?itemGroup=CLOSEOUT&pageSize=100');
    const byItem = (rows: Doc[], itemId: string) => Math.round(rows.filter((r) => r.itemId === itemId).reduce((s, r) => s + r.qty, 0) * 1e4) / 1e4;
    for (const [itemId, qty] of [[gear, 15], [mixer, 1], [scrapItem, 0.5]] as const) {
      const rows = await ledger(itemId);
      expect([itemId, net(rows), byItem(statement.items, itemId), byItem(valuation.items, itemId)]).toEqual([itemId, qty, qty, qty]);
      // Valuation report value = the FIFO value of the ledger rows = the Stock Statement value.
      const fifo = valuate('FIFO', rows as StockMove[]);
      const rep = valuation.items.find((r: Doc) => r.itemId === itemId);
      expect(rep.value).toBeCloseTo(fifo.value, 1);
      expect(statement.items.filter((r: Doc) => r.itemId === itemId).reduce((s: number, r: Doc) => s + r.value, 0)).toBeCloseTo(rep.value, 1);
    }
    expect(valuation.summary.totalValue).toBeCloseTo(statement.summary.totalValue, 1);

    // WIP is empty; consumption = issued less returned = what production used (BOM 4) plus scrap (1), at the ledger's cost.
    expect((await get(`/stores/wip?jobCardId=${jc.id}`)).items).toEqual([]);
    const used = await get(`/stores/stock/consumption?groupBy=jobCard&jobCardId=${jc.id}&from=2026-07-01&to=2026-07-31`);
    expect(used.items.map((c: Doc) => [c.jobCardNo, c.itemId, c.issuedQty, c.returnedQty, c.consumedQty])).toEqual([[jc.docNo, gear, 8, 3, 5]]);
    expect(used.items[0].consumedQty).toBe(wipBefore[0].consumed);
    const ispOut = gearRows.filter((r) => r.voucher === 'ISP').reduce((s, r) => s + r.value, 0);
    const irIn = gearRows.filter((r) => r.voucher === 'IR').reduce((s, r) => s + r.value, 0);
    expect(used.summary.value).toBeCloseTo(ispOut - irIn, 2);
    // The job card's material cost is the same consumption.
    const card = await get(`/production/job-cards/${jc.id}`);
    expect(Number(card.materialAmount)).toBeCloseTo(used.summary.value, 2);
    expect(card.completedQty).toBe('1');

    // Ageing and non-moving read the same ledger: the 15 gears are all in the under-30-days bucket on 31 July.
    const age = await get(`/stores/stock/ageing?itemId=${gear}&asOf=2026-07-31`);
    expect(age.items[0].qty).toBe(15);
    expect(age.items[0].buckets.D0_30.qty).toBe(15);
    expect((await get(`/stores/stock/non-moving?itemGroup=CLOSEOUT&asOf=2026-07-31&days=30`)).total).toBe(0);
    // The append-only ledger: nothing was ever changed or removed.
    await expect(t.prisma.$executeRawUnsafe(`UPDATE "sto_stock_ledger" SET "qty_in" = 0 WHERE "id" = '${gearRows[0].id}'`)).rejects.toThrow();
  });
});
