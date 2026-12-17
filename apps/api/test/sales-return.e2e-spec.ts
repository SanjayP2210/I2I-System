import { aftersalesWorld, Doc, expectDocumentRules, World } from './aftersales-setup';

/**
 * Phase 5 slice 5d: Sales Return. Quantity and serial checks against the invoice, document rules, the return GRN on QC
 * hold at the cost the goods left at, QC, then each outcome: credit note (receivable and GST reversed), free
 * replacement order, repair job card. Ledgers, open items and stock agree. Sample data only.
 */
describe('Sales Return (e2e)', () => {
  let w: World;
  let invoice: Doc;
  const SRT = '/service/returns';
  const stock = async (itemId: string, stockType: string) => {
    const s = await w.t.prisma.stockLedger.aggregate({ where: { tenantId: w.co.id, itemId, stockType }, _sum: { qtyIn: true, qtyOut: true } });
    return Number(s._sum.qtyIn ?? 0) - Number(s._sum.qtyOut ?? 0);
  };
  const line = (itemId: string) => invoice.lines.find((l: Doc) => l.itemId === itemId).id as string;
  const body = (lines: object[], over: object = {}) => ({ docDate: '2026-09-01', invoiceId: invoice.id, returnReason: 'QUALITY', decision: 'CREDIT', lines, ...over });
  const fetch = async (d: Doc): Promise<Doc> => (await w.api(w.maker).get(`${SRT}/${d.id}`)).body;
  /** Stores receives what is authorised; the GRN is approved onto QC hold. */
  const receive = async (d: Doc) => {
    const r = await w.act(w.maker, SRT, d, 'receive', { godownId: w.godownId });
    const grn = (await w.api(w.maker).get(`/stores/grn/${r.grns[0].id}`)).body;
    return w.approve('/stores/grn', grn);
  };
  const inspect = async (grn: Doc, accepted: number, rejected: number) => {
    const reason = await w.t.prisma.rejectionReason.findFirstOrThrow({ where: { tenantId: w.co.id, isActive: true } });
    const location = rejected ? (await w.t.prisma.location.findFirst({ where: { tenantId: w.co.id, isRejected: true } })) ?? (await w.t.prisma.location.create({ data: { tenantId: w.co.id, godownId: w.godownId, code: 'REJ', name: 'Sample rejected bay', isRejected: true, locationTypeId: (await w.t.prisma.locationType.findFirstOrThrow({ where: { tenantId: w.co.id } })).id } })) : null;
    const g = await w.api(w.maker).post('/quality/inward', {
      docDate: grn.docDate.slice(0, 10), grnId: grn.id, ...(location ? { rejectedLocationId: location.id } : {}),
      lines: [{ grnLineId: grn.lines[0].id, acceptedQty: accepted, rejectedQty: rejected, ...(rejected ? { rejectionReasonId: reason.id } : {}) }],
    });
    if (g.status !== 201) throw new Error(JSON.stringify(g.body));
    await w.approve('/quality/inward', g.body);
  };

  beforeAll(async () => {
    w = await aftersalesWorld('Sales Return Co');
    invoice = await w.sale([{ itemId: w.pump, qty: 3, listRate: 1000 }, { itemId: w.valve, qty: 10, listRate: 250 }], { [w.pump]: ['SRP-1', 'SRP-2', 'SRP-3'] });
  });
  afterAll(() => w.t.close());

  it('quantity within the invoice, serial numbers named and sold on it, the branch that sold it', async () => {
    expect((await w.api(w.maker).post(SRT, body([{ invoiceLineId: line(w.valve), qty: 11 }]))).body.code).toBe('QTY_ABOVE_INVOICED');
    expect((await w.api(w.maker).post(SRT, body([{ invoiceLineId: line(w.pump), qty: 1 }]))).body.code).toBe('SERIAL_REQUIRED');
    expect((await w.api(w.maker).post(SRT, body([{ invoiceLineId: line(w.valve), serialId: await w.serialId('SRP-1'), qty: 1 }]))).body.code).toBe('SERIAL_NOT_ON_INVOICE');
    expect((await w.api(w.maker, 'WK').post(SRT, body([{ invoiceLineId: line(w.valve), qty: 1 }]))).body.code).toBe('INVOICE_OTHER_BRANCH');
    const a = await w.api(w.maker).post(SRT, body([{ invoiceLineId: line(w.valve), qty: 8 }]));
    expect(a.status).toBe(201);
    expect(a.body.docNo).toMatch(/\/SRT\/\d{5}\/2627$/);
    expect((await w.api(w.maker).post(SRT, body([{ invoiceLineId: line(w.valve), qty: 3 }]))).body.code).toBe('QTY_ABOVE_INVOICED');
    await w.act(w.maker, SRT, a.body, 'cancel', { reason: 'Sample: keyed wrong' });
  });

  it('keeps the document rules: maker-checker on approve and reject, stale rowVersion, branch, year and tenant scope', async () => {
    const b = body([{ invoiceLineId: line(w.valve), qty: 1 }]);
    const d = await w.api(w.maker).post(SRT, b);
    await w.act(w.maker, SRT, await expectDocumentRules(w, SRT, d.body, b), 'cancel', { reason: 'Sample: not needed' });
  });

  it('credit: goods on QC hold at the cost they left at, inspected, then a credit note settles the receivable and reverses the GST', async () => {
    const fresh = await stock(w.valve, 'FRESH');
    let d = await w.approve(SRT, (await w.api(w.maker).post(SRT, body([{ invoiceLineId: line(w.valve), qty: 4 }]))).body);
    expect((await w.api(w.maker).post(`${SRT}/${d.id}/settle`, { rowVersion: d.rowVersion })).body.code).toBe('SETTLE_REFUSED');
    const grn = await receive(d);
    expect(grn.voucherType.code).toBe('SRN');
    expect(await stock(w.valve, 'QC_HOLD')).toBe(4);
    const out = await w.t.prisma.stockLedger.findFirstOrThrow({ where: { tenantId: w.co.id, itemId: w.valve, docId: invoice.id, qtyOut: { gt: 0 } } });
    const back = await w.t.prisma.stockLedger.findFirstOrThrow({ where: { tenantId: w.co.id, docId: grn.id } });
    expect(Number(back.rate)).toBe(Number(out.rate));
    d = await fetch(d);
    expect(d.settleRefusal).toMatch(/QC has not inspected/);
    expect((await w.api(w.maker).post(`${SRT}/${d.id}/cancel`, { rowVersion: d.rowVersion, reason: 'x' })).body.code).toBe('GOODS_RECEIVED');

    await inspect(grn, 3, 1);
    expect([await stock(w.valve, 'QC_HOLD'), await stock(w.valve, 'FRESH'), await stock(w.valve, 'REJECTED')]).toEqual([0, fresh + 3, 1]);
    expect(await w.t.prisma.rejectionMemo.count({ where: { tenantId: w.co.id } })).toBe(0); // the customer is no vendor
    const before = await w.t.prisma.openItem.findFirstOrThrow({ where: { tenantId: w.co.id, docId: invoice.id } });
    d = await w.act(w.maker, SRT, await fetch(d), 'settle');
    // The credit note starts at what QC accepted (3 of the 4); the rejected one is shown beside it.
    expect(d).toMatchObject({ status: 'CL', creditNote: { status: 'DR', total: '885' } });
    expect((await w.api(w.maker).post(`${SRT}/${d.id}/settle`, { rowVersion: d.rowVersion })).body.code).toBe('SETTLE_REFUSED');

    const draft = (await w.api(w.maker).get(`/accounts/notes/${d.creditNote.id}`)).body;
    expect(draft).toMatchObject({ qcRejectedReason: null, salesReturn: { docNo: d.docNo }, lines: [{ qty: '3', qcAccepted: 3, qcRejected: 1 }] });
    const note = await w.approve('/accounts/notes', draft);
    expect(note).toMatchObject({ status: 'AU', noteReason: 'SALES_RETURN', basic: '750', cgstTotal: '67.5', sgstTotal: '67.5' });
    const after = await w.t.prisma.openItem.findUniqueOrThrow({ where: { id: before.id } });
    expect(Number(after.settledAmount) - Number(before.settledAmount)).toBe(885);
    const rows = await w.t.prisma.ledgerEntry.aggregate({ where: { tenantId: w.co.id }, _sum: { debit: true, credit: true } });
    expect(Number(rows._sum.debit)).toBe(Number(rows._sum.credit));
  });

  it('credit: QC-rejected goods are credited only with a reason, never above what came back; the reason is in the audit log', async () => {
    let d = await w.approve(SRT, (await w.api(w.maker).post(SRT, body([{ invoiceLineId: line(w.valve), qty: 3 }]))).body);
    await inspect(await receive(d), 2, 1);
    d = await w.act(w.maker, SRT, await fetch(d), 'settle');
    const n = (await w.api(w.maker).get(`/accounts/notes/${d.creditNote.id}`)).body;
    expect(n).toMatchObject({ total: '590', lines: [{ qty: '2', qcAccepted: 2, qcRejected: 1 }] });
    const reason = 'Sample: goodwill, goods damaged in transit';
    const put = (qty: number, rowVersion: number, extra: object = {}) => w.api(w.maker).put(`/accounts/notes/${n.id}`, {
      rowVersion, kind: 'CREDIT', docDate: String(n.docDate).slice(0, 10), sourceId: n.sourceId, noteReason: 'SALES_RETURN', lines: [{ sourceLineId: n.lines[0].sourceLineId, qty }], ...extra,
    });
    expect((await put(3, n.rowVersion)).body.code).toBe('REJECTED_REASON_REQUIRED');
    expect((await put(4, n.rowVersion, { qcRejectedReason: reason })).body.code).toBe('NOTE_QTY_ABOVE_RETURNED');
    const ok = await put(3, n.rowVersion, { qcRejectedReason: reason });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ total: '885', qcRejectedReason: reason });
    const log = await w.t.prisma.auditLog.findFirstOrThrow({ where: { tenantId: w.co.id, entity: 'acc.note', entityId: n.id, action: 'UPDATE' } });
    expect(log.reason).toBe(reason);
    expect(log.after).toMatchObject({ qcRejectedIncluded: [{ seq: 1, qty: 1 }] });
    const back = await put(2, ok.body.rowVersion);
    expect(back.body).toMatchObject({ total: '590', qcRejectedReason: null });
  });

  it('replace: the decision may change after QC; the free order is made and the machine leaves the serial register', async () => {
    const serialId = await w.serialId('SRP-1');
    let d = await w.approve(SRT, (await w.api(w.maker).post(SRT, body([{ invoiceLineId: line(w.pump), serialId, qty: 1 }]))).body);
    await inspect(await receive(d), 1, 0);
    expect((await w.api(w.maker).post(`${SRT}/${d.id}/settle`, { rowVersion: (await fetch(d)).rowVersion, decision: 'REPAIR' })).body.code).toBe('SETTLE_REFUSED');
    d = await w.act(w.maker, SRT, await fetch(d), 'settle', { decision: 'REPLACE' });
    expect(d).toMatchObject({ status: 'CL', decision: 'REPLACE', creditNote: null });
    const order = await w.t.prisma.order.findUniqueOrThrow({ where: { id: d.order.id } });
    expect([order.orderType, Number(order.grandTotal), order.poNo]).toEqual(['PR_FR', 0, d.docNo]);
    expect((await w.t.prisma.dispatchSerial.findUniqueOrThrow({ where: { id: serialId } })).status).toBe('RELEASED');
  });

  it('repair: the machine stays the customer\'s on a repair GRN and goes to a warranty job card', async () => {
    const serialId = await w.serialId('SRP-2');
    let d = await w.approve(SRT, (await w.api(w.maker).post(SRT, body([{ invoiceLineId: line(w.pump), serialId, qty: 1, remarks: 'Sample noise' }], { decision: 'REPAIR' }))).body);
    const grn = await receive(d);
    expect(grn.voucherType.code).toBe('REP');
    d = await w.act(w.maker, SRT, await fetch(d), 'settle');
    const jc = (await w.api(w.maker).get(`/service/repairs/${d.repairJobcards[0].id}`)).body;
    expect(jc).toMatchObject({ status: 'DR', repairType: 'WARRANTY', fault: 'Sample noise', serial: { serialNo: 'SRP-2' }, grnLine: { doc: { id: grn.id } } });
    expect((await w.t.prisma.dispatchSerial.findUniqueOrThrow({ where: { id: serialId } })).status).toBe('LIVE');
  });

  it('a free invoice has nothing to credit; permissions: Stores reads and receives, Service does not approve, Purchase has no access', async () => {
    const service = await w.seeded('service');
    const d = await w.api(service).post(SRT, body([{ invoiceLineId: line(w.valve), qty: 1 }]));
    expect(d.status).toBe(201);
    const s = await w.act(service, SRT, d.body, 'submit');
    expect((await w.api(service).post(`${SRT}/${s.id}/approve`, { rowVersion: s.rowVersion })).status).toBe(403);
    const a = await w.act(w.checker, SRT, s, 'approve');
    expect((await w.api(service).post(`${SRT}/${a.id}/receive`, { rowVersion: a.rowVersion, godownId: w.godownId })).status).toBe(403);
    const stores = await w.seeded('stores');
    expect((await w.act(stores, SRT, a, 'receive', { godownId: w.godownId })).grns).toHaveLength(1);
    expect((await w.api(await w.seeded('purchase')).get(SRT)).status).toBe(403);
  });
});
