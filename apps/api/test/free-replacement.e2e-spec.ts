import { aftersalesWorld, Doc, expectDocumentRules, otherCompany, World } from './aftersales-setup';

/**
 * Phase 5 slice 5b: Free Replacement Request. Warranty checked from the serial (or the invoice date), quantity within
 * the invoice, FR numbering without gaps, maker-checker and scope, the order made by the approval, its FOC invoice with
 * no payment step and no posting, the new serial linked to the request. Sample data only.
 */
describe('Free Replacement Request (e2e)', () => {
  let w: World;
  let invoice: Doc;
  let oldSale: Doc;
  const FR = '/service/free-replacements';
  const body = async (serial: string, over: object = {}) => ({
    docDate: '2026-09-01', invoiceId: invoice.id, frType: 'WARRANTY', remarks: 'Sample seal failed', lines: [{ serialId: await w.serialId(serial), qty: 1, description: 'Seal leak' }], ...over,
  });

  beforeAll(async () => {
    w = await aftersalesWorld('Free Replacement Co');
    invoice = await w.sale([{ itemId: w.pump, qty: 3, listRate: 1000 }, { itemId: w.valve, qty: 4, listRate: 250 }], { [w.pump]: ['FRP-1', 'FRP-2', 'FRP-3'] });
    oldSale = await w.sale([{ itemId: w.valve, qty: 2, listRate: 250 }], { [w.valve]: ['FRV-1'] });
    // A machine whose warranty ran out before the request.
    await w.t.prisma.dispatchSerial.updateMany({ where: { tenantId: w.co.id, serialNo: 'FRV-1' }, data: { warrantyStart: new Date('2025-07-01'), warrantyEnd: new Date('2026-06-30') } });
  });
  afterAll(() => w.t.close());

  it('the invoice brings its goods with their warranty; only issued invoices of the company are offered', async () => {
    const g = await w.api(w.maker).get(`${FR}/invoices/${invoice.id}?on=2026-09-01`);
    expect(g.status).toBe(200);
    expect(g.body.lines[0].serials.map((s: Doc) => [s.serialNo, s.warranty])).toEqual([['FRP-1', 'IN_WARRANTY'], ['FRP-2', 'IN_WARRANTY'], ['FRP-3', 'IN_WARRANTY']]);
    expect((await w.api(w.maker).get(`${FR}/invoices?q=aftersales`)).body.total).toBe(2);
    const foreign = await otherCompany(w, 'Other FR Co');
    expect((await w.api(foreign).get(`${FR}/invoices/${invoice.id}`)).status).toBe(404);
  });

  it('refuses: out of warranty, another invoice\'s serial, above the invoiced quantity, the same machine twice; no number is used up', async () => {
    const first = await w.api(w.maker).post(FR, await body('FRP-3'));
    expect(first.status).toBe(201);
    const out = await w.api(w.maker).post(FR, { docDate: '2026-09-01', invoiceId: oldSale.id, frType: 'WARRANTY', lines: [{ serialId: await w.serialId('FRV-1'), qty: 1 }] });
    expect(out.body.code).toBe('OUT_OF_WARRANTY');
    expect((await w.api(w.maker).post(FR, await body('FRV-1'))).body.code).toBe('SERIAL_NOT_ON_INVOICE');
    expect((await w.api(w.maker).post(FR, await body('FRP-3'))).body.code).toBe('SERIAL_ALREADY_REPLACED');
    expect((await w.api(w.maker).post(FR, await body('FRP-1', { lines: [{ itemId: w.valve, qty: 5 }] }))).body.code).toBe('QTY_ABOVE_INVOICED');
    expect((await w.api(w.maker).post(FR, await body('FRP-1', { docDate: '2026-07-10' }))).body.code).toBe('DATE_BEFORE_INVOICE');
    // The same out-of-warranty machine may be supplied free of cost on purpose.
    const free = await w.api(w.maker).post(FR, { docDate: '2026-09-01', invoiceId: oldSale.id, frType: 'ADDITIONAL', lines: [{ itemId: w.valve, qty: 1 }] });
    expect(free.status).toBe(201);
    const no = (x: string) => Number(/FR\/(\d{5})\//.exec(x)![1]);
    expect(no(free.body.docNo)).toBe(no(first.body.docNo) + 1);
  });

  it('keeps the document rules: maker-checker on approve and reject, stale rowVersion, branch, year and tenant scope', async () => {
    const b = await body('FRP-2');
    const d = await w.api(w.maker).post(FR, b);
    expect(d.status).toBe(201);
    const rejected = await expectDocumentRules(w, FR, d.body, b);
    await w.act(w.maker, FR, rejected, 'cancel', { reason: 'Sample: not needed' });
  });

  it('approval makes the free order; its FOC invoice needs no payment, posts nothing, and its serial is linked to the request', async () => {
    const d = (await w.api(w.maker).post(FR, await body('FRP-1'))).body as Doc;
    expect(d).toMatchObject({ status: 'DR', totalValue: '1000', lines: [expect.objectContaining({ warrantyStatus: 'IN_WARRANTY' })] });
    const s = await w.act(w.maker, FR, d, 'submit');
    const mine = (await w.api(w.checker).get('/my-work')).body.groups.find((g: Doc) => g.type === 'ser.free_replacement');
    expect(mine.items.map((i: Doc) => i.id)).toContain(d.id);
    const a = await w.act(w.checker, FR, s, 'approve');
    expect(a.status).toBe('AU');
    const order = await w.t.prisma.order.findUniqueOrThrow({ where: { id: a.order.id }, include: { lines: true } });
    expect([order.orderType, order.status, Number(order.grandTotal), order.enteredBy, order.poNo]).toEqual(['PR_FR', 'B', 0, w.makerId, d.docNo]);
    expect([Number(order.lines[0].listRate), Number(order.lines[0].discPct)]).toEqual([1000, 100]);

    // Cancelling the request waits for its order.
    const live = await w.api(w.maker).post(`${FR}/${a.id}/cancel`, { rowVersion: a.rowVersion, reason: 'x' });
    expect(live.body.code).toBe('ORDER_LIVE');

    const inv = await w.invoiceOrder(order.id, { invoiceType: 'FREE_REPLACEMENT', serials: { [w.pump]: ['FRP-NEW-1'] } });
    expect(inv.docNo).toMatch(/^FOC\/2627\//);
    expect(Number(inv.invoiceTotal)).toBe(0);
    expect(await w.t.prisma.accVoucher.count({ where: { tenantId: w.co.id, sourceId: inv.id } })).toBe(0);
    expect(await w.t.prisma.openItem.count({ where: { tenantId: w.co.id, docId: inv.id } })).toBe(0);
    expect((await w.api(w.maker).get(`${FR}/${a.id}`)).body.sentSerials.map((x: Doc) => x.serialNo)).toEqual(['FRP-NEW-1']);
    expect((await w.t.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('E');
  });

  it('permissions: Service makes requests and does not approve them; Stores has no access', async () => {
    const service = await w.seeded('service');
    const d = await w.api(service).post(FR, await body('FRP-2'));
    expect(d.status).toBe(201);
    const s = await w.act(service, FR, d.body, 'submit');
    expect((await w.api(service).post(`${FR}/${s.id}/approve`, { rowVersion: s.rowVersion })).status).toBe(403);
    expect((await w.api(await w.seeded('stores')).get(FR)).status).toBe(403);
    expect((await w.api(service).get(`${FR}/export`)).status).toBe(200);
  });
});
